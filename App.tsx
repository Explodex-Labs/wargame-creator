
import React, { useState, useEffect, useRef } from 'react';
import { AppMode, Story, StoryNode } from './types';
import { INITIAL_STORY } from './constants';
import StoryPlayer from './components/StoryPlayer';
import StoryEditor from './components/StoryEditor';
import StoryVisualizer from './components/StoryVisualizer';
import { Play, Edit3, Network, Compass, BookOpen, User, Upload, ArrowRight, X, Loader2, Sparkles, AlertTriangle } from 'lucide-react';
import { resizeBase64Image, generateInitialStory } from './services/geminiService';

const App: React.FC = () => {
  const [mode, setMode] = useState<AppMode>('welcome');
  const [playerName, setPlayerName] = useState('');
  const [story, setStory] = useState<Story>(INITIAL_STORY);
  const [pendingImport, setPendingImport] = useState<Story | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isForging, setIsForging] = useState(false);
  const [forgeTheme, setForgeTheme] = useState('');
  const [showForgeWizard, setShowForgeWizard] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [editorIsDirty, setEditorIsDirty] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasApiKey = !!process.env.API_KEY;

  useEffect(() => {
    const saved = localStorage.getItem('adventure_forge_story');
    if (saved) {
      try {
        setStory(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to load saved story");
      }
    }
  }, []);

  const safeSetMode = (newMode: AppMode) => {
    if (mode === 'editing' && editorIsDirty) {
      if (!confirm("You have unsaved changes in the Editor. Discard and leave?")) {
        return;
      }
    }
    setMode(newMode);
  };

  const handleUpdateStory = (newStory: Story) => {
    setStory(newStory);
    try {
      const data = JSON.stringify(newStory);
      localStorage.setItem('adventure_forge_story', data);
      setSaveError(false);
    } catch (e) {
      console.warn("Storage Limit Reached: Manual export recommended.");
      setSaveError(true);
    }
  };

  const handleForgeStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgeTheme.trim() || !hasApiKey) return;
    
    setIsForging(true);
    try {
      const newStory = await generateInitialStory(forgeTheme);
      handleUpdateStory(newStory);
      setShowForgeWizard(false);
      setMode('playing');
      if (playerName === '') setPlayerName('Adventurer');
    } catch (err) {
      alert("The mystical weave is tangled. Try a different theme.");
    } finally {
      setIsForging(false);
    }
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
          const nodeIds = Object.keys(part.nodes);
          for (const id of nodeIds) {
            const node = part.nodes[id];
            if (node.imageUrl && node.imageUrl.startsWith('data:image')) {
              try {
                node.imageUrl = await resizeBase64Image(node.imageUrl, 800);
              } catch (e) {
                console.warn("Resize failed for node", id);
              }
            }
          }
          Object.assign(allNodes, part.nodes);
        }
        
        // Use the chunk that has the startNodeId as the primary template
        if (!mergedStory || part.startNodeId) {
          mergedStory = part;
        }
      }

      if (mergedStory) {
        mergedStory.nodes = allNodes;
        setPendingImport(mergedStory);
      } else {
        throw new Error("No valid story data found.");
      }
    } catch (err) {
      console.error(err);
      alert("Corrupted saga parts or invalid format.");
    } finally {
      setIsImporting(false);
      event.target.value = '';
    }
  };

  const finalizeImport = (chosenMode: AppMode) => {
    if (!pendingImport) return;
    handleUpdateStory(pendingImport);
    if (playerName === '') setPlayerName('Adventurer');
    setMode(chosenMode);
    setPendingImport(null);
  };

  return (
    <div className={`${mode === 'playing' ? 'h-dvh overflow-hidden' : 'min-h-screen'} flex flex-col bg-slate-950 text-slate-100`}>
      <input type="file" ref={fileInputRef} onChange={handleImportFile} accept=".json" multiple className="hidden" />
      
      {(isImporting || isForging) && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/80 backdrop-blur-md">
           <div className="text-center animate-pulse">
              <Loader2 className="w-16 h-16 animate-spin text-indigo-500 mx-auto mb-4" />
              <p className="text-xl font-bold text-white uppercase tracking-widest">{isForging ? 'Forging Saga...' : 'Absorbing Data...'}</p>
           </div>
        </div>
      )}

      {showForgeWizard && hasApiKey && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-950/95 backdrop-blur-lg animate-in fade-in zoom-in duration-300">
          <div className="bg-slate-900 border border-slate-700 p-10 rounded-3xl shadow-2xl max-w-lg w-full relative">
            <button onClick={() => setShowForgeWizard(false)} className="absolute top-6 right-6 text-slate-500 hover:text-white transition-colors"><X className="w-6 h-6" /></button>
            <div className="mb-8">
              <Sparkles className="w-12 h-12 text-amber-400 mb-4" />
              <h3 className="text-3xl font-extrabold text-white mb-2">Infinite Forge</h3>
              <p className="text-slate-400">Describe the seed of your world and let the AI weave the starting paths.</p>
            </div>
            <form onSubmit={handleForgeStory} className="space-y-6">
              <textarea 
                value={forgeTheme}
                onChange={(e) => setForgeTheme(e.target.value)}
                placeholder="e.g. A space station lost in a nebula, or a clockwork kingdom under siege."
                rows={4}
                className="w-full bg-slate-950 border-2 border-slate-800 rounded-2xl px-5 py-4 text-white focus:outline-none focus:border-indigo-500 transition-all text-lg"
                autoFocus
              />
              <button type="submit" className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-4 rounded-2xl shadow-xl transition-all flex items-center justify-center gap-3 text-lg">Forge Journey</button>
            </form>
          </div>
        </div>
      )}

      {pendingImport && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur animate-in fade-in duration-300">
          <div className="bg-slate-900 border border-slate-700 p-8 rounded-3xl shadow-2xl max-w-sm w-full text-center relative">
             <button onClick={() => setPendingImport(null)} className="absolute top-4 right-4 text-slate-500 hover:text-white"><X className="w-5 h-5" /></button>
             <Upload className="w-12 h-12 text-emerald-400 mx-auto mb-4" />
             <h3 className="text-xl font-bold text-white mb-2">Saga Detected</h3>
             <p className="text-slate-400 text-sm mb-8">"<span className="text-slate-200">{pendingImport.name}</span>" is ready for integration.</p>
             <div className="grid gap-3">
                <button onClick={() => finalizeImport('playing')} className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-3 rounded-xl transition-all">Begin Wargame</button>
                <button onClick={() => finalizeImport('editing')} className="w-full bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold py-3 rounded-xl border border-slate-700">Open Editor</button>
             </div>
          </div>
        </div>
      )}
      
      <nav className="sticky top-0 z-50 flex h-16 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-3 sm:px-6">
        <div className="flex items-center gap-3 cursor-pointer" onClick={() => safeSetMode('welcome')}>
          <div className="bg-indigo-600 p-1.5 rounded-lg"><Compass className="w-5 h-5 text-white" /></div>
          <h1 className="text-sm font-bold tracking-tighter text-white sm:text-lg">WargameForge</h1>
        </div>
        {mode !== 'welcome' && (
          <div className="flex gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
            <button onClick={() => safeSetMode('playing')} className={`rounded-lg px-2 py-1.5 text-[10px] font-bold transition sm:px-4 sm:text-xs ${mode === 'playing' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-slate-200'}`}>PLAY</button>
            <button onClick={() => safeSetMode('editing')} className={`rounded-lg px-2 py-1.5 text-[10px] font-bold transition sm:px-4 sm:text-xs ${mode === 'editing' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-slate-200'}`}>EDITOR</button>
            <button onClick={() => safeSetMode('visualizing')} className={`rounded-lg px-2 py-1.5 text-[10px] font-bold transition sm:px-4 sm:text-xs ${mode === 'visualizing' ? 'bg-indigo-600 text-white' : 'text-slate-500 hover:text-slate-200'}`}>GRAPH</button>
          </div>
        )}
      </nav>

      <main className={`flex flex-1 flex-col ${mode === 'playing' ? 'min-h-0 overflow-hidden' : ''}`}>
        {saveError && (
          <div className="flex shrink-0 items-center justify-center gap-3 border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 animate-in slide-in-from-top duration-300 sm:px-6">
             <AlertTriangle className="w-4 h-4 text-amber-500" />
             <p className="text-xs font-bold text-amber-200/80 uppercase tracking-widest">Storage limit hit. Use "Export" in the Editor to manually save your work!</p>
             <button onClick={() => setSaveError(false)} className="ml-4 text-slate-500 hover:text-white"><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {mode === 'welcome' && (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full text-center">
              <BookOpen className="w-16 h-16 text-indigo-500 mx-auto mb-8 opacity-20" />
              <h2 className="text-4xl font-extrabold mb-4 text-white">Wargame Creator</h2>
              <p className="text-slate-400 mb-10 text-lg">A new wargame awaits your command.</p>
              
              <div className="space-y-4">
                <div className="relative">
                  <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <input type="text" placeholder="Adventurer Name" value={playerName} onChange={(e) => setPlayerName(e.target.value)} className="w-full pl-12 pr-4 py-4 bg-slate-900 border-2 border-slate-800 rounded-2xl focus:outline-none focus:border-indigo-500 text-white transition-all" />
                </div>
                
                <div className="grid gap-3">
                  <button onClick={() => { if (playerName) safeSetMode('playing'); else alert('Who are you?'); }} className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-bold py-4 rounded-2xl shadow-xl flex items-center justify-center gap-2">Enter the World <ArrowRight className="w-5 h-5" /></button>
                  {hasApiKey && (
                    <button onClick={() => setShowForgeWizard(true)} className="w-full bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold py-4 rounded-2xl border border-amber-900/30 flex items-center justify-center gap-2"><Sparkles className="w-5 h-5" />Forge New World</button>
                  )}
                </div>
              </div>

              <div className="mt-12 flex justify-center gap-6">
                  <button onClick={() => fileInputRef.current?.click()} className="text-slate-600 hover:text-indigo-400 text-[10px] font-bold uppercase tracking-widest flex items-center gap-2 transition-colors"><Upload className="w-4 h-4" /> Import Saga</button>
              </div>
            </div>
          </div>
        )}

        {mode === 'playing' && <div className="min-h-0 flex-1"><StoryPlayer story={story} playerName={playerName || 'Adventurer'} onUpdateStory={handleUpdateStory} onReset={() => safeSetMode('welcome')} /></div>}
        {mode === 'editing' && <StoryEditor story={story} onUpdateStory={handleUpdateStory} onExit={() => safeSetMode('welcome')} onDirtyChange={setEditorIsDirty} />}
        {mode === 'visualizing' && <StoryVisualizer story={story} />}
      </main>

      <footer className="flex h-10 shrink-0 items-center justify-between border-t border-slate-900 bg-slate-950 px-3 text-[8px] font-bold uppercase tracking-wider text-slate-700 sm:px-6 sm:text-[9px] sm:tracking-widest">
        <span>Saga: {story.name}</span>
        <div className="flex items-center gap-4">
          {saveError && <span className="text-amber-600">Manual Save Required</span>}
          <span>{hasApiKey ? 'Gemini-AI Engine 3.0' : 'Offline Mode'}</span>
        </div>
      </footer>
    </div>
  );
};

export default App;
