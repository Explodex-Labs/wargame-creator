
import React, { useState, useEffect, useRef } from 'react';
import { Story, StoryNode, Choice } from '../types';
import { generateNextSteps, generateImageForNode, generateSpeech, decodeBase64, pcmToWav, resizeBase64Image } from '../services/geminiService';
import { ArrowLeft, ArrowRight, Sparkles, Loader2, RefreshCcw, Image as ImageIcon, Volume2, VolumeX, Settings, Download, FileImage, Compass, Zap, Cpu, ChevronDown, X } from 'lucide-react';

interface StoryPlayerProps {
  story: Story;
  playerName: string;
  onUpdateStory: (newStory: Story) => void;
  onReset: () => void;
}

const AI_VOICES = [
  { name: 'Kore', label: 'Mystical' },
  { name: 'Puck', label: 'Ethereal' },
  { name: 'Charon', label: 'Deep' },
  { name: 'Fenrir', label: 'Gravely' },
  { name: 'Zephyr', label: 'Soft' }
];

const SPEEDS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0, 2.5, 3.0];

const StoryPlayer: React.FC<StoryPlayerProps> = ({ story, playerName, onUpdateStory, onReset }) => {
  const hasApiKey = !!process.env.API_KEY;

  const [currentNodeId, setCurrentNodeId] = useState(story.startNodeId);
  const [history, setHistory] = useState<string[]>([story.startNodeId]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [isNarrating, setIsNarrating] = useState(false);
  const [showFullSettings, setShowFullSettings] = useState(false);
  
  // Narration Config
  const [useAiVoice, setUseAiVoice] = useState(hasApiKey);
  const [selectedAiVoice, setSelectedAiVoice] = useState('Kore');
  const [selectedLocalVoiceURI, setSelectedLocalVoiceURI] = useState<string>('');
  const [localVoices, setLocalVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const storyContentRef = useRef<HTMLDivElement | null>(null);

  const currentNode = story.nodes[currentNodeId];

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      synthRef.current = window.speechSynthesis;
      const updateVoices = () => {
        const voices = window.speechSynthesis.getVoices();
        setLocalVoices(voices);
        if (voices.length > 0 && !selectedLocalVoiceURI) {
          const defaultVoice = voices.find(v => v.default) || voices[0];
          setSelectedLocalVoiceURI(defaultVoice.voiceURI);
        }
      };
      updateVoices();
      window.speechSynthesis.onvoiceschanged = updateVoices;
    }
  }, [selectedLocalVoiceURI]);

  const [isPlayingSaved, setIsPlayingSaved] = useState(false);
  const savedAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
    if (savedAudioRef.current && !currentNode.audioSpeed) {
      savedAudioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed, currentNode.audioSpeed]);

  useEffect(() => {
    if (storyContentRef.current) {
      storyContentRef.current.scrollTop = 0;
    }
    return () => {
      stopAudio();
      stopSavedAudio();
    };
  }, [currentNodeId]);

  const stopSavedAudio = () => {
    if (savedAudioRef.current) {
      savedAudioRef.current.pause();
      savedAudioRef.current.onended = null;
      savedAudioRef.current = null;
    }
    setIsPlayingSaved(false);
  };

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current = null;
    }
    if (synthRef.current) {
      synthRef.current.cancel();
    }
    utteranceRef.current = null;
    setIsNarrating(false);
  };

  const handlePlaySavedAudio = () => {
    if (isPlayingSaved) {
      stopSavedAudio();
      return;
    }
    if (!currentNode?.audioUrl) return;

    // Stop live narration if playing
    if (isNarrating) stopAudio();

    try {
      const audio = new Audio(currentNode.audioUrl);
      // Use saved speed if available, otherwise use player speed
      const speed = currentNode.audioSpeed || playbackSpeed;
      audio.defaultPlaybackRate = speed;
      audio.playbackRate = speed;
      
      audio.onended = () => setIsPlayingSaved(false);
      audio.onerror = () => {
        setIsPlayingSaved(false);
        console.error("Failed to play saved audio");
      };
      savedAudioRef.current = audio;
      setIsPlayingSaved(true);
      audio.play();
    } catch (err) {
      console.error("Audio playback error", err);
      setIsPlayingSaved(false);
    }
  };

  const handleReadAloud = async () => {
    if (isNarrating) {
      stopAudio();
      return;
    }
    
    // Stop saved audio if playing
    if (isPlayingSaved) stopSavedAudio();

    if (!currentNode) return;

    const textToSpeak = currentNode.content.replace(/{name}/g, playerName);
    setIsNarrating(true);

    if (useAiVoice && hasApiKey) {
      try {
        const audioUrl = await generateSpeech(textToSpeak, selectedAiVoice);
        if (!audioUrl) throw new Error("No audio generated");
        
        const audio = new Audio(audioUrl);
        audio.defaultPlaybackRate = playbackSpeed;
        audio.playbackRate = playbackSpeed;
        
        audio.onended = () => {
          setIsNarrating(false);
        };
        
        audioRef.current = audio;
        audio.play();
      } catch (err) {
        console.error("AI Narration failed", err);
        setIsNarrating(false);
      }
    } else {
      if (!synthRef.current) {
        alert("Local text-to-speech is not supported.");
        setIsNarrating(false);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      const voice = localVoices.find(v => v.voiceURI === selectedLocalVoiceURI);
      if (voice) utterance.voice = voice;
      utterance.rate = playbackSpeed;
      utterance.onend = () => setIsNarrating(false);
      utterance.onerror = () => setIsNarrating(false);
      utteranceRef.current = utterance;
      synthRef.current.speak(utterance);
    }
  };

  const handleChoice = (targetId: string) => {
    stopAudio();
    setCurrentNodeId(targetId);
    setHistory(prev => [...prev, targetId]);
  };

  const handleStepBack = () => {
    if (history.length <= 1) return;
    stopAudio();
    const newHistory = [...history];
    newHistory.pop();
    setCurrentNodeId(newHistory[newHistory.length - 1]);
    setHistory(newHistory);
  };

  const handleAiGeneration = async () => {
    if (!hasApiKey) return;
    setIsGenerating(true);
    try {
      const storyHistory = history.map(id => ({
        id,
        title: story.nodes[id].title,
        content: story.nodes[id].content
      }));

      const result = await generateNextSteps(playerName, storyHistory, currentNode, story.nodes);
      const newStory = { ...story };
      
      const newChoices: Choice[] = result.choices.map((c, idx) => {
        if (c.targetExistingNodeId && newStory.nodes[c.targetExistingNodeId]) {
          return {
            id: `ai-link-${Date.now()}-${idx}`,
            text: c.text,
            targetNodeId: c.targetExistingNodeId
          };
        }

        const newId = `ai-node-${Date.now()}-${idx}`;
        newStory.nodes[newId] = {
          id: newId,
          title: `The Path of ${c.text}`,
          content: c.nodeDescription || "The story unfolds...",
          choices: [],
          isAiGenerated: true
        };
        return {
          id: `ai-choice-${Date.now()}-${idx}`,
          text: c.text,
          targetNodeId: newId
        };
      });

      newStory.nodes[currentNodeId] = {
        ...currentNode,
        content: result.nodeContent || currentNode.content,
        choices: newChoices
      };

      onUpdateStory(newStory);
    } catch (err) {
      alert("The mystical energies failed.");
    } finally {
      setIsGenerating(false);
    }
  };

  const isVideoUrl = (url?: string) => url?.startsWith('data:video/') || url?.endsWith('.mp4') || url?.endsWith('.webm');

  if (!currentNode) return null;

  return (
    <div className="h-full min-h-0 w-full overflow-hidden p-2 sm:p-4 lg:p-5">
      <div className="grid h-full min-h-0 grid-cols-1 overflow-hidden rounded-2xl border border-slate-700/50 bg-slate-800/40 shadow-2xl backdrop-blur-xl lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:rounded-3xl">
        <div className="relative flex h-[20dvh] min-h-24 max-h-[180px] items-center justify-center border-b border-slate-700/50 bg-slate-950 group sm:h-[24dvh] sm:max-h-[240px] md:h-[32dvh] md:max-h-[320px] lg:h-full lg:max-h-none lg:min-h-0 lg:border-b-0 lg:border-r">
          {currentNode.imageUrl ? (
            isVideoUrl(currentNode.imageUrl) ? (
              <video src={currentNode.imageUrl} className="w-full h-full object-contain" autoPlay loop muted playsInline />
            ) : (
              <img src={currentNode.imageUrl} className="w-full h-full object-contain animate-in fade-in duration-1000" alt={currentNode.title} />
            )
          ) : (
            <div className="flex flex-col items-center gap-3 text-slate-600 bg-slate-900 w-full h-full justify-center">
              {isGeneratingImage ? <Loader2 className="w-10 h-10 animate-spin text-indigo-500" /> : <ImageIcon className="w-12 h-12 opacity-20" />}
            </div>
          )}
          {history.length > 1 && (
            <button onClick={handleStepBack} aria-label="Go back one scene" title="Previous scene" className="absolute left-3 top-3 rounded-full bg-slate-900/80 p-2.5 text-white shadow-xl backdrop-blur transition-all hover:bg-indigo-600 sm:left-4 sm:top-4">
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          
          <button
            onClick={() => setShowFullSettings(!showFullSettings)}
            className={`absolute right-3 top-3 z-20 rounded-full p-2.5 backdrop-blur transition-all sm:right-4 sm:top-4 ${
              showFullSettings ? 'bg-indigo-600 text-white shadow-lg' : 'bg-slate-900/80 text-slate-400 hover:text-white'
            }`}
            title="Narration Settings"
            aria-label="Narration settings"
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>

        <div className="relative flex min-h-0 flex-col gap-3 p-3 sm:gap-4 sm:p-5 lg:p-7">
          {/* Quick Controls */}
          <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-slate-700/40 bg-slate-950/50 p-2 shadow-inner sm:gap-3 sm:p-3">
             <button 
               onClick={handleReadAloud} 
               aria-label={isNarrating ? 'Stop live narration' : 'Read scene aloud'}
               title={isNarrating ? 'Stop live narration' : 'Read scene aloud'}
               className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-all shadow-lg ${
                 isNarrating 
                 ? 'bg-red-600 text-white' 
                 : 'bg-indigo-600 text-white hover:bg-indigo-500'
               }`}
             >
               {isNarrating ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
             </button>

             {currentNode.audioUrl && (
               <button 
                 onClick={handlePlaySavedAudio} 
                 aria-label={isPlayingSaved ? 'Stop saved narration' : 'Play saved narration'}
                 title={isPlayingSaved ? 'Stop saved narration' : 'Play saved narration'}
                 className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-all shadow-lg ${
                   isPlayingSaved 
                   ? 'bg-red-600 text-white' 
                   : 'bg-emerald-600 text-white hover:bg-emerald-500'
                 }`}
               >
                 {isPlayingSaved ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
               </button>
             )}

             <div className="mx-1 hidden h-8 w-px bg-slate-800 sm:block"></div>

             <div className="relative flex min-w-[76px] flex-col gap-1">
                <label className="ml-1 text-[9px] font-bold uppercase tracking-wider text-slate-500">Speed</label>
                <select 
                  value={playbackSpeed}
                  onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
                  aria-label="Narration playback speed"
                  className="w-full appearance-none rounded-lg border border-slate-800 bg-slate-900 px-2 py-2 text-xs font-bold text-slate-200 outline-none transition-all focus:ring-1 focus:ring-indigo-500"
                >
                  {SPEEDS.map(s => <option key={s} value={s}>{s.toFixed(1)}x</option>)}
                </select>
             </div>

             <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="ml-1 flex items-center justify-between">
                   <label className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                      Narrator: {(useAiVoice && hasApiKey) ? 'AI' : 'Local'}
                   </label>
                   {hasApiKey && (
                    <button
                      onClick={() => setUseAiVoice(!useAiVoice)}
                      aria-label="Change live voice"
                      title="Change live voice"
                      className="rounded-md p-1 text-indigo-400 transition hover:bg-slate-800 hover:text-indigo-300"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                   )}
                </div>
                
                {useAiVoice && hasApiKey ? (
                  <select 
                    value={selectedAiVoice}
                    onChange={(e) => setSelectedAiVoice(e.target.value)}
                    aria-label="AI narrator voice"
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-xs font-medium rounded-lg px-2 py-2.5 outline-none"
                  >
                    {AI_VOICES.map(v => <option key={v.name} value={v.name}>{v.label}</option>)}
                  </select>
                ) : (
                  <select 
                    value={selectedLocalVoiceURI}
                    onChange={(e) => setSelectedLocalVoiceURI(e.target.value)}
                    aria-label="Local narrator voice"
                    className="w-full bg-slate-900 border border-slate-800 text-slate-200 text-[11px] font-medium rounded-lg px-2 py-2.5 outline-none truncate"
                  >
                    {localVoices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>) }
                    {localVoices.length === 0 && <option disabled>No browser voices found</option>}
                  </select>
                )}
             </div>
          </div>

          {/* Full Settings Panel (Missing previously) */}
          {showFullSettings && (
            <div className="absolute right-3 top-14 z-30 max-h-[75%] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-xl animate-in slide-in-from-top-2 duration-300 sm:right-5 sm:w-80 sm:p-6">
              <div className="absolute top-0 right-0 p-3"><Settings className="w-12 h-12 text-slate-800/30" /></div>
              <div className="relative space-y-6">
                <div className="flex justify-between items-center">
                  <h4 className="text-sm font-bold text-white">Advanced Narration</h4>
                  <button onClick={() => setShowFullSettings(false)} className="text-slate-500 hover:text-white transition-colors"><X className="w-4 h-4" /></button>
                </div>
                
                <div className="space-y-3">
                   <label className="block text-[10px] font-bold uppercase text-slate-500 tracking-widest">Playback Velocity</label>
                   <div className="flex items-center gap-4">
                      <input 
                        type="range" 
                        min="0.5" 
                        max="3.0" 
                        step="0.1" 
                        value={playbackSpeed} 
                        onChange={(e) => setPlaybackSpeed(parseFloat(e.target.value))}
                        className="flex-1 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                      />
                      <span className="w-12 text-center text-sm font-black text-indigo-400">{playbackSpeed.toFixed(1)}x</span>
                   </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                   <button 
                     onClick={() => setUseAiVoice(true)}
                     disabled={!hasApiKey}
                     className={`flex flex-col items-center gap-2 p-4 rounded-2xl border transition-all ${useAiVoice && hasApiKey ? 'bg-indigo-600/10 border-indigo-500 text-indigo-400' : 'bg-slate-800/50 border-slate-800 text-slate-600'}`}
                   >
                      <Cpu className="w-5 h-5" />
                      <span className="text-[10px] font-bold uppercase">Gemini AI</span>
                   </button>
                   <button 
                     onClick={() => setUseAiVoice(false)}
                     className={`flex flex-col items-center gap-2 p-4 rounded-2xl border transition-all ${!useAiVoice ? 'bg-emerald-600/10 border-emerald-500 text-emerald-400' : 'bg-slate-800/50 border-slate-800 text-slate-600'}`}
                   >
                      <Zap className="w-5 h-5" />
                      <span className="text-[10px] font-bold uppercase">Local Voice</span>
                   </button>
                </div>

                {!hasApiKey && <p className="text-[10px] text-amber-500/80 font-medium italic text-center">AI Voices are disabled (No API Key found).</p>}
              </div>
            </div>
          )}

          <div ref={storyContentRef} className="min-h-20 flex-1 overflow-y-auto overscroll-contain pr-1 sm:min-h-24 sm:pr-2">
             <h2 className="mb-2 text-xl font-bold tracking-tight text-white sm:mb-3 sm:text-2xl lg:text-3xl">{currentNode.title}</h2>
             <p className="story-text whitespace-pre-wrap text-base leading-relaxed text-slate-200 sm:text-lg lg:text-xl">
               {currentNode.content.replace(/{name}/g, playerName)}
             </p>
          </div>

          <div className="flex max-h-[28%] shrink-0 flex-col gap-2 overflow-y-auto overscroll-contain pr-1 sm:max-h-[30%] lg:max-h-[35%]">
            {currentNode.choices.length > 0 ? (
              currentNode.choices.map((choice) => (
                <button 
                  key={choice.id} 
                  onClick={() => handleChoice(choice.targetNodeId)} 
                  className="group flex w-full shrink-0 items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-700/20 px-3 py-2 text-left shadow-sm transition-all hover:border-indigo-500 hover:bg-indigo-600/10 sm:rounded-2xl sm:px-4 sm:py-3"
                >
                  <span className="text-sm font-semibold text-slate-200 group-hover:text-white sm:text-base">{choice.text}</span>
                  <ArrowRight className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-hover:translate-x-1 group-hover:text-indigo-400" />
                </button>
              ))
            ) : (
              hasApiKey ? (
                <div className="py-1 text-center">
                  <button onClick={handleAiGeneration} disabled={isGenerating} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-5 py-3 text-sm font-bold shadow-xl transition-all hover:scale-[1.02] disabled:opacity-60 sm:px-8 sm:text-base">
                    {isGenerating ? <Loader2 className="w-6 h-6 animate-spin" /> : <Sparkles className="w-6 h-6" />}
                    {isGenerating ? 'Forging Path...' : 'Explore Further'}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/50 p-3 text-center">
                  <p className="text-xs text-slate-500 sm:text-sm">The saga ends here. No further paths have been woven.</p>
                </div>
              )
            )}
          </div>

          <div className="flex shrink-0 justify-center gap-8 pt-1 text-[10px] font-bold uppercase tracking-widest text-slate-600">
             <button onClick={() => confirm("Restart?") && setCurrentNodeId(story.startNodeId)} className="hover:text-indigo-400 flex items-center gap-2 transition-colors"><RefreshCcw className="w-3.5 h-3.5" /> Restart</button>
             <button onClick={onReset} className="hover:text-indigo-400 flex items-center gap-2 transition-colors"><Compass className="w-3.5 h-3.5" /> Portal</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StoryPlayer;
