
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Story, StoryNode, Choice } from '../types';
import { 
  Plus, 
  ImageIcon, 
  Film, 
  Sparkles, 
  Loader2, 
  Download, 
  Upload, 
  X, 
  FileText, 
  Compass, 
  Search, 
  Filter, 
  Link2Off,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  ChevronRight,
  Volume2,
  VolumeX,
  Trash2,
  Skull,
  GitBranch,
  AlertTriangle,
  Save
} from 'lucide-react';
import { generateImageForNode, resizeBase64Image, generateSpeech } from '../services/geminiService';
import { exportCampaign, getCampaignExportDetails, importCampaignFiles } from '../services/campaignStorageService';

type SidebarFilterMode = 'all' | 'no_media' | 'image' | 'video' | 'dead_end';

const isVideoUrl = (url?: string) => url?.startsWith('data:video/') || url?.endsWith('.mp4') || url?.endsWith('.webm');

const formatFileSize = (size: number) => {
  if (size < 1024) return `${size} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = size / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`;
};

interface StoryEditorProps {
  story: Story;
  onUpdateStory: (newStory: Story) => void;
  onExit: () => void;
  onDirtyChange?: (isDirty: boolean) => void;
}

const StoryEditor: React.FC<StoryEditorProps> = ({ story, onUpdateStory, onExit, onDirtyChange }) => {
  const hasApiKey = !!process.env.API_KEY;

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(story.startNodeId);
  const [editNode, setEditNode] = useState<StoryNode | null>(story.nodes[story.startNodeId] || null);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [navigationPendingId, setNavigationPendingId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportName, setExportName] = useState(`${story.name}_Campaign`);
  const [isImporting, setIsImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSidebarVisible, setIsSidebarVisible] = useState(window.innerWidth > 1024);
  
  // Search and filter states
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilterMode>('all');
  const [inboundSearch, setInboundSearch] = useState('');
  const [choiceDestSearch, setChoiceDestSearch] = useState<Record<string, string>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaUploadRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isDirty = useMemo(() => {
    if (!editNode || !selectedNodeId) return false;
    const original = story.nodes[selectedNodeId];
    if (!original) return false;
    return JSON.stringify(editNode) !== JSON.stringify(original);
  }, [editNode, selectedNodeId, story.nodes]);

  const campaignToExport = useMemo(() => {
    if (!isDirty || !editNode) return story;
    return {
      ...story,
      nodes: {
        ...story.nodes,
        [editNode.id]: editNode,
      },
    };
  }, [editNode, isDirty, story]);
  const exportDetails = useMemo(() => getCampaignExportDetails(campaignToExport), [campaignToExport]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Close sidebar on mobile when a node is selected
  const handleSelectNode = (id: string, force: boolean = false, nodes = story.nodes) => {
    if (!force && isDirty) {
      setNavigationPendingId(id);
      return;
    }
    stopAudio();
    const node = nodes[id];
    if (!node) return;
    
    setSelectedNodeId(id);
    setEditNode({ ...node });
    setInboundSearch('');
    setChoiceDestSearch({});
    if (window.innerWidth < 1024) {
      setIsSidebarVisible(false);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    return () => stopAudio();
  }, []);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsPlayingAudio(false);
  };

  const handlePlayAudio = () => {
    if (isPlayingAudio) {
      stopAudio();
      return;
    }
    if (!editNode?.audioUrl) return;

    try {
      const audio = new Audio(editNode.audioUrl);
      if (editNode.audioSpeed) {
        audio.playbackRate = editNode.audioSpeed;
        audio.defaultPlaybackRate = editNode.audioSpeed;
      }
      audio.onended = () => setIsPlayingAudio(false);
      audio.onerror = () => {
        setIsPlayingAudio(false);
        alert("Failed to play audio.");
      };
      audioRef.current = audio;
      setIsPlayingAudio(true);
      audio.play();
    } catch (err) {
      console.error("Audio playback error", err);
      setIsPlayingAudio(false);
    }
  };

  const filteredNodes = useMemo(() => {
    let allNodes = Object.values(story.nodes) as StoryNode[];
    if (sidebarFilter === 'no_media') {
      allNodes = allNodes.filter(node => !node.imageUrl);
    } else if (sidebarFilter === 'image') {
      allNodes = allNodes.filter(node => !!node.imageUrl && !isVideoUrl(node.imageUrl));
    } else if (sidebarFilter === 'video') {
      allNodes = allNodes.filter(node => !!node.imageUrl && isVideoUrl(node.imageUrl));
    } else if (sidebarFilter === 'dead_end') {
      allNodes = allNodes.filter(node => node.choices.length === 0);
    }

    if (!sidebarSearch.trim()) return allNodes;
    const term = sidebarSearch.toLowerCase();
    return allNodes.filter(node => 
      node.title.toLowerCase().includes(term) || 
      node.id.toLowerCase().includes(term) ||
      node.content.toLowerCase().includes(term)
    );
  }, [story.nodes, sidebarSearch, sidebarFilter]);

  const linkedNodeIds = useMemo(() => {
    const ids = new Set<string>();
    (Object.values(story.nodes) as StoryNode[]).forEach(node => {
      node.choices.forEach(choice => ids.add(choice.targetNodeId));
    });
    return ids;
  }, [story.nodes]);

  const inboundLinks = useMemo(() => {
    if (!selectedNodeId) return [];
    const links = (Object.values(story.nodes) as StoryNode[]).filter(node => 
      node.choices.some(choice => choice.targetNodeId === selectedNodeId)
    );
    if (!inboundSearch.trim()) return links;
    const term = inboundSearch.toLowerCase();
    return links.filter(node => 
      node.title.toLowerCase().includes(term) || 
      node.id.toLowerCase().includes(term)
    );
  }, [story.nodes, selectedNodeId, inboundSearch]);

  const handleExit = () => {
    if (isDirty) {
      setNavigationPendingId('EXIT_SAGA'); // Special key for exiting
      return;
    }
    onExit();
  };

  const handleModalSave = () => {
    if (!editNode || !navigationPendingId) return;
    const newStory = { 
      ...story,
      nodes: {
        ...story.nodes,
        [editNode.id]: { ...editNode }
      }
    };
    onUpdateStory(newStory);
    const targetId = navigationPendingId;
    setNavigationPendingId(null);
    if (targetId === 'EXIT_SAGA') onExit();
    else if (targetId === 'NEW_CHAPTER') handleAddNode(true);
    else handleSelectNode(targetId, true);
  };

  const handleModalDiscard = () => {
    if (!navigationPendingId) return;
    const targetId = navigationPendingId;
    setNavigationPendingId(null);
    if (targetId === 'EXIT_SAGA' ) onExit();
    else if (targetId === 'NEW_CHAPTER') handleAddNode(true);
    else handleSelectNode(targetId, true);
  };

  const handleSaveNode = () => {
    if (!editNode) return;
    const newStory = { 
      ...story,
      nodes: {
        ...story.nodes,
        [editNode.id]: { ...editNode }
      }
    };
    onUpdateStory(newStory);
    
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2000);
  };

  const handleAddNode = (force: boolean = false) => {
    if (!force && isDirty) {
      setNavigationPendingId('NEW_CHAPTER');
      return;
    }
    const newId = `node-${Date.now()}`;
    const newNode: StoryNode = {
      id: newId,
      title: 'New Chapter',
      content: 'A new thread begins...',
      choices: []
    };
    
    const newStory = { 
      ...story,
      nodes: {
        ...story.nodes,
        [newId]: newNode
      }
    };
    
    onUpdateStory(newStory);
    
    // Select the new node directly to avoid waiting for prop propagation
    stopAudio();
    setSelectedNodeId(newId);
    setEditNode({ ...newNode });
    setInboundSearch('');
    setChoiceDestSearch({});
    if (window.innerWidth < 1024) {
      setIsSidebarVisible(false);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteNode = (id: string) => {
    if (id === story.startNodeId) {
      alert("The origin cannot be unmade.");
      return;
    }
    if (confirm("Permanently erase this scene from the timeline?")) {
      const newNodes = { ...story.nodes };
      delete newNodes[id];
      
      // Clean up broken links in other nodes
      Object.keys(newNodes).forEach(nodeId => {
        const node = newNodes[nodeId];
        if (node.choices.some(c => c.targetNodeId === id)) {
           newNodes[nodeId] = {
             ...node,
             choices: node.choices.filter(c => c.targetNodeId !== id)
           };
        }
      });

      const newStory = { 
        ...story,
        nodes: newNodes
      };
      onUpdateStory(newStory);
      handleSelectNode(story.startNodeId);
    }
  };

  const handleAddChoice = () => {
    if (!editNode) return;
    const newChoice: Choice = {
      id: `choice-${Date.now()}`,
      text: 'New Path',
      targetNodeId: story.startNodeId
    };
    setEditNode({
      ...editNode,
      choices: [...editNode.choices, newChoice]
    });
  };

  const handleGenerateImage = async () => {
    if (!editNode || !hasApiKey) return;
    setIsGeneratingImage(true);
    try {
      const imageUrl = await generateImageForNode(editNode.title, editNode.content, story.imageStyle);
      setEditNode({ ...editNode, imageUrl });
    } catch (err) {
      alert("The visual forge failed. Check your description.");
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!editNode || !hasApiKey) return;
    setIsGeneratingAudio(true);
    try {
      const audioUrl = await generateSpeech(editNode.content);
      // We don't bake the speed into the WAV (Gemini TTS doesn't support it),
      // but we save the current playback speed preference to the node.
      // For simplicity, we'll use a default or let the user set it.
      setEditNode({ ...editNode, audioUrl });
    } catch (err) {
      alert("The sonic forge failed. The muses are silent.");
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  const processFile = (file: File) => {
    if (!file || !editNode) return;
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    const isAudio = file.type.startsWith('audio/');

    if (!isImage && !isVideo && !isAudio) {
      alert("Format not supported. Use an image, video, or audio file.");
      return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
      const base64 = e.target?.result;
      if (typeof base64 !== 'string') {
        alert('The selected media could not be read.');
        return;
      }

      try {
        if (isImage && !file.type.includes('gif')) {
          const resized = await resizeBase64Image(base64, 800);
          setEditNode({ ...editNode, imageUrl: resized });
        } else if (isAudio) {
          setEditNode({ ...editNode, audioUrl: base64 });
        } else {
          setEditNode({ ...editNode, imageUrl: base64 });
        }
      } catch (error) {
        console.error('Media processing failed', error);
        alert(`Media processing failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    };
    reader.onerror = () => {
      console.error('Media file could not be read', reader.error);
      alert('The selected media file could not be read.');
    };
    reader.readAsDataURL(file);
  };

  const handleMediaUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processFile(file);
    event.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleExportClick = () => {
    setExportName(`${story.name}_Campaign`);
    setExportProgress(0);
    setIsExportModalOpen(true);
  };

  const handleExport = async () => {
    setIsExporting(true);
    setExportProgress(0);
    try {
      await exportCampaign(campaignToExport, exportName, setExportProgress);
      setIsExportModalOpen(false);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        console.error(err);
        alert(`Campaign export failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    setIsImporting(true);
    try {
      const mergedStory = await importCampaignFiles(files);
      onUpdateStory(mergedStory);
      handleSelectNode(mergedStory.startNodeId, true, mergedStory.nodes);
      alert('Campaign data imported and assembled.');
    } catch (err) {
      console.error(err);
      alert(`Campaign import failed: ${err instanceof Error ? err.message : 'Check that the selected JSON or ZIP files contain valid campaign data.'}`);
    } finally {
      setIsImporting(false);
      event.target.value = ''; 
    }
  };

  return (
    <div className="flex h-[calc(100vh-64px)] overflow-hidden relative">
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleImportFile} 
        accept=".json,.zip"
        multiple
        className="hidden" 
      />
      <input 
        type="file" 
        ref={mediaUploadRef} 
        onChange={handleMediaUpload} 
        accept="image/*,video/*,audio/*" 
        className="hidden" 
      />
      
      {/* Sidebar: Node List */}
      <div className={`
        ${isSidebarVisible ? 'translate-x-0 w-full sm:w-80' : '-translate-x-full w-0 sm:w-0 overflow-hidden'} 
        transition-all duration-300 ease-in-out
        bg-slate-900 border-r border-slate-800 flex flex-col shrink-0 
        absolute lg:relative z-40 h-full
      `}>
        <div className="p-4 bg-slate-950/50 border-b border-slate-800">
           <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-400" />
                <label className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Campaign Identity</label>
              </div>
              <div className="flex gap-1">
                <button 
                  onClick={handleImportClick} 
                  disabled={isImporting}
                  className="p-1.5 hover:bg-slate-800 rounded text-amber-500 transition-colors"
                  title="Import Campaign JSON/ZIP"
                >
                  {isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                </button>
                <button 
                  onClick={handleExportClick}
                  disabled={isExporting}
                  className="p-1.5 hover:bg-slate-800 rounded text-emerald-500 transition-colors"
                  title="Export Campaign JSON/ZIP"
                >
                  {isExporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                </button>
                <button 
                  onClick={() => setIsSidebarVisible(false)}
                  className="p-1.5 hover:bg-slate-800 rounded text-slate-400 lg:hidden"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
           </div>
           <input
             type="text"
             value={story.name}
             onChange={(e) => onUpdateStory({ ...story, name: e.target.value })}
             className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
             placeholder="Story Name..."
           />
        </div>

        <div className="px-4 py-3 bg-slate-950/30 border-b border-slate-800/50">
           <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
              <input 
                type="text" 
                placeholder="Search nodes..." 
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-12 py-1.5 text-xs text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none">
                <span className="text-[10px] font-mono text-slate-500">
                  {filteredNodes.length}/{Object.keys(story.nodes).length}
                </span>
                {sidebarSearch && <button onClick={(e) => { e.stopPropagation(); setSidebarSearch(''); }} className="pointer-events-auto text-slate-500 hover:text-white"><X className="w-3 h-3" /></button>}
              </div>
           </div>
        </div>

        <div className="px-4 py-3 bg-slate-950/30 border-b border-slate-800/50">
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              aria-label="Filter missions"
              value={sidebarFilter}
              onChange={event => setSidebarFilter(event.target.value as SidebarFilterMode)}
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer font-medium"
            >
              <option value="all">All Missions ({Object.keys(story.nodes).length})</option>
              <option value="no_media">No Image/Video</option>
              <option value="image">Image Missions</option>
              <option value="video">Video Missions</option>
              <option value="dead_end">Dead Ends (No Choices)</option>
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {filteredNodes.map((node) => {
            const isOrphan = node.id !== story.startNodeId && !linkedNodeIds.has(node.id);
            const hasMedia = !!node.imageUrl;
            const isVideo = isVideoUrl(node.imageUrl);
            const choiceCount = node.choices.length;
            const isDeadEnd = choiceCount === 0;

            return (
              <button
                key={node.id}
                onClick={() => handleSelectNode(node.id)}
                className={`w-full text-left px-4 py-3 border-b border-slate-800/30 transition group ${
                  selectedNodeId === node.id ? 'bg-slate-800 border-l-4 border-l-indigo-500' : 'border-l-4 border-l-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <p className="text-sm font-medium text-slate-200 truncate">{node.title || "Untitled"}</p>
                    <div className="flex items-center gap-1 shrink-0">
                      {hasMedia && (
                        <span title={isVideo ? "Has Video" : "Has Image"}>
                          {isVideo ? <Film className="w-3 h-3 text-indigo-400" /> : <ImageIcon className="w-3 h-3 text-indigo-400" />}
                        </span>
                      )}
                      {isOrphan && <span title="Orphan Node (No Incoming Links)"><Link2Off className="w-3 h-3 text-amber-500" /></span>}
                      {isDeadEnd ? (
                        <span title="Dead End (No Choices)"><Skull className="w-3 h-3 text-red-400 opacity-60" /></span>
                      ) : (
                        <div title={`${choiceCount} choice${choiceCount === 1 ? '' : 's'}`} className="flex items-center gap-0.5 text-indigo-400/60">
                           <GitBranch className="w-2.5 h-2.5 rotate-90" />
                           <span className="text-[9px] font-mono font-bold leading-none">{choiceCount}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  {node.id === story.startNodeId && <span title="Start Node" className="flex shrink-0"><Compass className="w-3 h-3 text-emerald-500" /></span>}
                </div>
              </button>
            );
          })}
        </div>
        
        <div className="p-4 border-t border-slate-800 bg-slate-950/50">
           <button onClick={() => handleAddNode()} className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-bold text-xs flex items-center justify-center gap-2 transition-all">
             <Plus className="w-4 h-4" /> Add Scene
           </button>
        </div>
      </div>

      {/* Sidebar Toggle (Visible only when sidebar is hidden) */}
      {!isSidebarVisible && (
        <button 
          onClick={() => setIsSidebarVisible(true)}
          className="absolute left-4 top-4 z-50 p-2.5 bg-indigo-600 text-white rounded-full shadow-lg hover:bg-indigo-500 transition-all scale-100 hover:scale-110 active:scale-95"
          title="Open Scene Menu"
        >
          <Menu className="w-5 h-5" />
        </button>
      )}

      {isExportModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="campaign-export-title"
            className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-center gap-3 mb-5">
              <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                <Download className="w-5 h-5" />
              </div>
              <div>
                <h3 id="campaign-export-title" className="text-xl font-bold text-white">Export Campaign</h3>
                <p className="text-xs text-slate-500">Review campaign size and export format.</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-5">
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] uppercase tracking-widest text-slate-500">Scenes</p>
                <p className="text-lg font-semibold text-white">{exportDetails.nodeCount}</p>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] uppercase tracking-widest text-slate-500">Embedded media</p>
                <p className="text-lg font-semibold text-white">{formatFileSize(exportDetails.embeddedMediaBytes)}</p>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] uppercase tracking-widest text-slate-500">Estimated data size</p>
                <p className="text-lg font-semibold text-white">{formatFileSize(exportDetails.estimatedJsonSize)}</p>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                <p className="text-[10px] uppercase tracking-widest text-slate-500">Likely format</p>
                <p className="text-lg font-semibold text-white">
                  {exportDetails.chunksCount !== 1 || exportDetails.estimatedJsonSize >= 2_000_000 ? 'ZIP' : 'JSON'}
                  {exportDetails.chunksCount > 1 ? ` · ${exportDetails.chunksCount} parts` : ''}
                </p>
              </div>
            </div>

            <label htmlFor="campaign-export-name" className="block text-xs font-bold uppercase tracking-widest text-slate-400 mb-2">
              Export filename
            </label>
            <input
              id="campaign-export-name"
              type="text"
              value={exportName}
              onChange={event => setExportName(event.target.value)}
              disabled={isExporting}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
              placeholder="Campaign name"
            />
            <p className="text-[10px] text-slate-500 mt-2 mb-6">The .json or .zip extension is added automatically.</p>

            {isExporting && (
              <div className="mb-6" aria-live="polite">
                <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                  <span>{exportProgress >= 100 ? 'Finalizing export' : 'Exporting campaign'}</span>
                  <span>{Math.round(exportProgress)}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Campaign export progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(exportProgress)}
                  className="h-2 overflow-hidden rounded-full bg-slate-800"
                >
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-[width] duration-200"
                    style={{ width: `${Math.min(100, Math.max(0, exportProgress))}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => setIsExportModalOpen(false)}
                disabled={isExporting}
                className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded-xl font-bold transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleExport}
                disabled={isExporting || !exportName.trim()}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {isExporting ? 'Exporting…' : 'Export'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Panel */}
      <div className={`flex-1 bg-slate-950 p-4 sm:p-8 overflow-y-auto transition-all ${!isSidebarVisible ? 'pl-16' : ''}`}>
        {editNode ? (
          <div className="max-w-4xl mx-auto space-y-8">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div className="flex items-center gap-3">
                 {isSidebarVisible && (
                    <button 
                      onClick={() => setIsSidebarVisible(false)}
                      className="hidden lg:flex p-2 hover:bg-slate-800 rounded-lg text-slate-400 transition-colors"
                      title="Collapse Sidebar"
                    >
                      <PanelLeftClose className="w-5 h-5" />
                    </button>
                 )}
                 <div className="relative flex items-center gap-2">
                   <h2 className="text-xl sm:text-2xl font-bold text-white">Scene Editor <span className="text-xs font-mono text-slate-500 ml-2 hidden sm:inline">ID: {editNode.id}</span></h2>
                   {isDirty && (
                     <div className="flex items-center gap-1.5 animate-pulse" title="Unsaved Changes">
                       <AlertTriangle className="w-4 h-4 text-amber-500" />
                       <span className="text-[10px] font-bold text-amber-500 uppercase tracking-tighter">Draft</span>
                     </div>
                   )}
                 </div>
              </div>
              <div className="flex gap-2 w-full sm:w-auto">
                <button 
                  onClick={handleExit} 
                  className="flex-1 sm:flex-none px-4 py-2 text-slate-400 hover:bg-slate-800 rounded-lg transition text-[10px] font-bold uppercase tracking-widest border border-slate-800"
                >
                  Exit Editor
                </button>
                <button onClick={() => handleDeleteNode(editNode.id)} className="flex-1 sm:flex-none px-4 py-2 text-red-500 hover:bg-red-500/10 rounded-lg transition text-[10px] font-bold uppercase tracking-widest">Delete</button>
                <button 
                  onClick={handleSaveNode} 
                  disabled={!isDirty || justSaved}
                  className={`flex-1 sm:flex-none px-6 py-2 rounded-lg transition-all duration-300 font-bold shadow-lg flex items-center justify-center gap-2 ${
                    justSaved
                    ? 'bg-emerald-500 text-white scale-105'
                    : isDirty 
                    ? 'bg-indigo-600 text-white hover:bg-indigo-500 hover:scale-105' 
                    : 'bg-slate-800 text-slate-500 cursor-not-allowed opacity-50'
                  }`}
                >
                  {justSaved ? (
                    <Sparkles className="w-4 h-4 animate-bounce" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  {justSaved ? 'Saga Preserved' : 'Save Scene'}
                </button>
              </div>
            </div>

            {/* Navigation Guard Modal */}
            {navigationPendingId && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200">
                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 max-w-md w-full shadow-2xl animate-in zoom-in-95 duration-200">
                  <div className="flex justify-center mb-6 text-amber-500">
                    <AlertTriangle className="w-16 h-16" />
                  </div>
                  <h3 className="text-2xl font-bold text-white text-center mb-2">Unsaved Echoes</h3>
                  <p className="text-slate-400 text-center mb-8">This scene contains changes that haven't been etched into the saga. How shall we proceed?</p>
                  
                  <div className="grid gap-3">
                    <button 
                      onClick={handleModalSave}
                      className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-all"
                    >
                      <Save className="w-4 h-4" /> Save & Continue
                    </button>
                    <button 
                      onClick={handleModalDiscard}
                      className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold transition-all"
                    >
                      Discard Fragments
                    </button>
                    <button 
                      onClick={() => setNavigationPendingId(null)}
                      className="w-full py-3 text-slate-500 hover:text-white font-bold transition-all"
                    >
                      Stay in Scene
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-8 space-y-6">
                <div 
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`relative aspect-video bg-slate-950 rounded-2xl border transition-all overflow-hidden group flex items-center justify-center ${
                    isDragging ? 'border-indigo-500 border-dashed ring-4 ring-indigo-500/20' : 'border-slate-800'
                  }`}
                >
                  {editNode.imageUrl ? (
                    isVideoUrl(editNode.imageUrl) ? (
                      <video src={editNode.imageUrl} className="w-full h-full object-contain" autoPlay loop muted playsInline />
                    ) : (
                      <img src={editNode.imageUrl} className="w-full h-full object-contain" alt="Scene Visual" />
                    )
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-slate-700 italic bg-slate-900">
                      <ImageIcon className={`w-12 h-12 mb-2 opacity-10 transition-transform ${isDragging ? 'scale-110' : ''}`} />
                      {isDragging ? 'Release to Upload' : 'No visual for this chapter'}
                    </div>
                  )}
                  <div className={`absolute inset-0 bg-slate-950/80 transition-opacity flex items-center justify-center gap-4 ${isDragging ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                    {isDragging ? (
                      <Upload className="w-10 h-10 text-indigo-400 animate-bounce" />
                    ) : (
                      <>
                        {hasApiKey && (
                          <button onClick={handleGenerateImage} disabled={isGeneratingImage} className="px-4 py-2 bg-indigo-600 text-white rounded-lg text-xs font-bold flex items-center gap-2">
                            {isGeneratingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} AI Forge
                          </button>
                        )}
                        <button onClick={() => mediaUploadRef.current?.click()} className="px-4 py-2 bg-slate-800 text-white rounded-lg text-xs font-bold">Upload Media</button>
                      </>
                    )}
                  </div>
                </div>

                {/* Audio Section */}
                <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-4 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`p-2 rounded-lg ${editNode.audioUrl ? 'bg-emerald-500/10 text-emerald-500' : 'bg-slate-800 text-slate-500'}`}>
                        <Volume2 className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-white">Scene Narration</p>
                        <p className="text-[10px] text-slate-500 uppercase tracking-widest">{editNode.audioUrl ? 'Audio Embedded' : 'No audio generated'}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      {editNode.audioUrl && (
                        <>
                          <button 
                            onClick={handlePlayAudio}
                            className={`p-2 rounded-lg transition ${isPlayingAudio ? 'bg-red-500/10 text-red-500' : 'bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20'}`}
                            title={isPlayingAudio ? "Stop Audio" : "Play Audio"}
                          >
                            {isPlayingAudio ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                          </button>
                          <button 
                            onClick={() => setEditNode({ ...editNode, audioUrl: undefined, audioSpeed: undefined })}
                            className="p-2 text-red-500 hover:bg-red-500/10 rounded-lg transition"
                            title="Remove Audio"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      {hasApiKey && (
                        <button 
                          onClick={handleGenerateAudio} 
                          disabled={isGeneratingAudio}
                          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white rounded-lg text-[10px] font-bold uppercase tracking-widest flex items-center gap-2 transition-all shadow-lg"
                        >
                          {isGeneratingAudio ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                          {editNode.audioUrl ? 'Regenerate Audio' : 'Forge Audio'}
                        </button>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-4 px-1">
                    <label className="text-[10px] font-bold uppercase text-slate-500 tracking-widest">Playback Speed</label>
                    <div className="flex-1 flex items-center gap-3">
                      <input 
                        type="range" 
                        min="0.5" 
                        max="2.0" 
                        step="0.1" 
                        value={editNode.audioSpeed || 1.0} 
                        onChange={(e) => setEditNode({ ...editNode, audioSpeed: parseFloat(e.target.value) })}
                        className="flex-1 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                      />
                      <span className="text-xs font-mono text-indigo-400 w-8">{(editNode.audioSpeed || 1.0).toFixed(1)}x</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <input type="text" value={editNode.title} onChange={e => setEditNode({ ...editNode, title: e.target.value })} placeholder="Scene Title..." className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-white font-bold" />
                  <textarea rows={8} value={editNode.content} onChange={e => setEditNode({ ...editNode, content: e.target.value })} className="w-full bg-slate-900 border border-slate-800 rounded-xl px-4 py-3 text-white story-text text-lg" placeholder="Narrate the story..." />
                </div>
              </div>

              <div className="lg:col-span-4 space-y-6">
                <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-5">
                  <h4 className="text-xs font-bold uppercase text-slate-500 mb-4 flex justify-between">Paths Leading Here <span className="text-indigo-400">{inboundLinks.length}</span></h4>
                  <div className="relative mb-3">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-600" />
                    <input type="text" placeholder="Filter sources..." value={inboundSearch} onChange={e => setInboundSearch(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-7 py-1 text-[10px] text-slate-300" />
                  </div>
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {inboundLinks.map(n => (
                      <button key={n.id} onClick={() => handleSelectNode(n.id)} className="w-full text-left p-2 bg-slate-950/50 rounded-lg text-[10px] text-slate-400 hover:text-white border border-transparent hover:border-indigo-500 truncate transition-all">
                        {n.title || n.id}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-5">
                  <div className="flex justify-between items-center mb-4">
                    <h4 className="text-xs font-bold uppercase text-slate-500">Choices</h4>
                    <button onClick={handleAddChoice} className="p-1 bg-indigo-600 rounded text-white hover:bg-indigo-500 transition"><Plus className="w-3 h-3" /></button>
                  </div>
                  <div className="space-y-4">
                    {editNode.choices.map((choice, idx) => (
                      <div key={choice.id} className="p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3 relative group">
                        <button onClick={() => setEditNode({...editNode, choices: editNode.choices.filter((_, i) => i !== idx)})} className="absolute -top-1 -right-1 p-1 bg-red-900 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity"><X className="w-2.5 h-2.5" /></button>
                        <input type="text" value={choice.text} onChange={e => {
                          const newChoices = [...editNode.choices];
                          newChoices[idx].text = e.target.value;
                          setEditNode({ ...editNode, choices: newChoices });
                        }} className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1.5 text-xs text-white" placeholder="Option text..." />
                        
                        <div className="space-y-1.5">
                          <div className="relative">
                             <Filter className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-600" />
                             <input 
                               type="text" 
                               placeholder="Filter destinations..." 
                               value={choiceDestSearch[choice.id] || ''}
                               onChange={e => setChoiceDestSearch({...choiceDestSearch, [choice.id]: e.target.value})}
                               className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-7 py-1 text-[10px] text-slate-400 mb-1.5"
                             />
                          </div>
                          <select value={choice.targetNodeId} onChange={e => {
                            const newChoices = [...editNode.choices];
                            newChoices[idx].targetNodeId = e.target.value;
                            setEditNode({ ...editNode, choices: newChoices });
                          }} className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1.5 text-[10px] text-slate-400">
                            {(Object.values(story.nodes) as StoryNode[])
                              .filter(n => n.title.toLowerCase().includes((choiceDestSearch[choice.id] || '').toLowerCase()) || n.id === choice.targetNodeId)
                              .map(n => <option key={n.id} value={n.id}>{n.title || "Untitled"}</option>)}
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-slate-800">
            <Compass className="w-20 h-20 opacity-5 mb-4" />
            <p className="text-slate-600 font-bold tracking-widest uppercase text-xs">Select a scene to begin forging</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default StoryEditor;
