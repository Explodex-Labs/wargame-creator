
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
  const [isImporting, setIsImporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isSidebarVisible, setIsSidebarVisible] = useState(window.innerWidth > 1024);
  
  // Search states
  const [sidebarSearch, setSidebarSearch] = useState('');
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

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  // Close sidebar on mobile when a node is selected
  const handleSelectNode = (id: string, force: boolean = false) => {
    if (!force && isDirty) {
      setNavigationPendingId(id);
      return;
    }
    stopAudio();
    const node = story.nodes[id];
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
    const allNodes = Object.values(story.nodes) as StoryNode[];
    if (!sidebarSearch.trim()) return allNodes;
    const term = sidebarSearch.toLowerCase();
    return allNodes.filter(node => 
      node.title.toLowerCase().includes(term) || 
      node.id.toLowerCase().includes(term) ||
      node.content.toLowerCase().includes(term)
    );
  }, [story.nodes, sidebarSearch]);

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
      const base64 = e.target?.result as string;
      if (isImage && !file.type.includes('gif')) {
        const resized = await resizeBase64Image(base64, 800);
        setEditNode({ ...editNode, imageUrl: resized });
      } else if (isAudio) {
        setEditNode({ ...editNode, audioUrl: base64 });
      } else {
        setEditNode({ ...editNode, imageUrl: base64 });
      }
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

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const CHUNK_SIZE = 40; 
      const nodesEntries = Object.entries(story.nodes);
      const totalNodes = nodesEntries.length;
      
      if (totalNodes === 0) throw new Error("An empty saga cannot be forged into a file.");

      const chunksCount = Math.ceil(totalNodes / CHUNK_SIZE);
      
      for (let i = 0; i < chunksCount; i++) {
        const start = i * CHUNK_SIZE;
        const end = start + CHUNK_SIZE;
        const currentChunkNodes = Object.fromEntries(nodesEntries.slice(start, end));
        
        // Construct a partial story object for this chunk
        const partialStory = {
          ...story,
          nodes: currentChunkNodes,
          _chunk: {
            index: i + 1,
            total: chunksCount,
            nodeCount: totalNodes
          }
        };

        const dataStr = JSON.stringify(partialStory, null, 2);
        const blob = new Blob([dataStr], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        
        const link = document.createElement('a');
        link.href = url;
        link.download = `${story.name.replace(/\s+/g, '_')}_Part_${i+1}_of_${chunksCount}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        
        // Small delay to ensure browser handles multiple downloads
        if (chunksCount > 1) {
             await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
      
      if (chunksCount > 1) {
        alert(`Vast Saga detected. It has been split into ${chunksCount} files. Ensure you keep all parts together!`);
      }
    } catch (err) {
      console.error(err);
      alert("The export ritual was interrupted. The saga is too grand for common strings.");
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
      let mergedStory: Story | null = null;
      const allNodes: Record<string, StoryNode> = {};

      for (const file of files) {
        const content = await file.text();
        const part = JSON.parse(content) as Story;
        
        if (part.nodes) {
          Object.assign(allNodes, part.nodes);
        }
        
        // Favor the part with the startNodeId as the foundation
        if (!mergedStory || part.startNodeId) {
          mergedStory = part;
        }
      }

      if (mergedStory) {
        mergedStory.nodes = allNodes;
        onUpdateStory(mergedStory);
        const startNodeId = mergedStory.startNodeId;
        if (story.nodes[startNodeId] || allNodes[startNodeId]) {
            handleSelectNode(startNodeId);
        }
        alert("Fragments gathered. Saga unified.");
      } else {
        throw new Error("No data found.");
      }
    } catch (err) {
      console.error(err);
      alert("Integration failed. Ensure all parts are valid Saga JSON fragments.");
    } finally {
      setIsImporting(false);
      event.target.value = ''; 
    }
  };

  const isVideoUrl = (url?: string) => url?.startsWith('data:video/') || url?.endsWith('.mp4') || url?.endsWith('.webm');

  return (
    <div className="flex h-[calc(100vh-64px)] overflow-hidden relative">
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleImportFile} 
        accept=".json" 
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
                <label className="text-[10px] font-bold uppercase text-slate-500 tracking-wider">Saga Identity</label>
              </div>
              <div className="flex gap-1">
                <button 
                  onClick={handleImportClick} 
                  disabled={isImporting}
                  className="p-1.5 hover:bg-slate-800 rounded text-amber-500 transition-colors"
                  title="Import Saga JSON"
                >
                  {isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                </button>
                <button 
                  onClick={handleExport} 
                  disabled={isExporting}
                  className="p-1.5 hover:bg-slate-800 rounded text-emerald-500 transition-colors"
                  title="Export Saga JSON"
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
