
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { GoogleGenAI, Modality, LiveServerMessage } from '@google/genai';
import { encode, decode, decodeAudioData, blobToBase64 } from '../utils/audio-helpers';

interface LiveSessionProps {
  onClose: () => void;
  onTranscription: (text: string, role: 'user' | 'assistant') => void;
}

const LiveSession: React.FC<LiveSessionProps> = ({ onClose, onTranscription }) => {
  const [isActive, setIsActive] = useState(false);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionRef = useRef<any>(null);
  const frameIntervalRef = useRef<number | null>(null);

  const startSession = useCallback(async () => {
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY || '' });
      
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      outputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      
      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            setIsActive(true);
            const source = audioContextRef.current!.createMediaStreamSource(stream);
            const scriptProcessor = audioContextRef.current!.createScriptProcessor(4096, 1, 1);
            
            scriptProcessor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              const l = inputData.length;
              const int16 = new Int16Array(l);
              for (let i = 0; i < l; i++) int16[i] = inputData[i] * 32768;
              
              const pcmBlob = {
                data: encode(new Uint8Array(int16.buffer)),
                mimeType: 'audio/pcm;rate=16000',
              };
              
              sessionPromise.then(session => {
                session.sendRealtimeInput({ media: pcmBlob });
              });
            };
            
            source.connect(scriptProcessor);
            scriptProcessor.connect(audioContextRef.current!.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio && outputAudioContextRef.current) {
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outputAudioContextRef.current.currentTime);
              const audioBuffer = await decodeAudioData(
                decode(base64Audio),
                outputAudioContextRef.current,
                24000,
                1
              );
              const source = outputAudioContextRef.current.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(outputAudioContextRef.current.destination);
              source.onended = () => sourcesRef.current.delete(source);
              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              sourcesRef.current.add(source);
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => s.stop());
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
            }

            if (message.serverContent?.outputTranscription) {
              onTranscription(message.serverContent.outputTranscription.text, 'assistant');
            }
            if (message.serverContent?.inputTranscription) {
              onTranscription(message.serverContent.inputTranscription.text, 'user');
            }
          },
          onerror: (e) => {
            console.error("Live Error:", e);
            setError("Failed to maintain live connection.");
          },
          onclose: () => setIsActive(false)
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } } },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          systemInstruction: "You are a live assistant. Be friendly, respond naturally to voice and video."
        }
      });

      sessionRef.current = await sessionPromise;
    } catch (err: any) {
      setError(err.message || "Failed to start live session.");
    }
  }, [onTranscription]);

  useEffect(() => {
    startSession();
    return () => {
      if (sessionRef.current) sessionRef.current.close();
      if (audioContextRef.current) audioContextRef.current.close();
      if (outputAudioContextRef.current) outputAudioContextRef.current.close();
      if (frameIntervalRef.current) clearInterval(frameIntervalRef.current);
    };
  }, [startSession]);

  const toggleCamera = async () => {
    if (!isCameraOn) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setIsCameraOn(true);
          
          frameIntervalRef.current = window.setInterval(async () => {
            if (videoRef.current && canvasRef.current && sessionRef.current) {
              const ctx = canvasRef.current.getContext('2d');
              canvasRef.current.width = videoRef.current.videoWidth;
              canvasRef.current.height = videoRef.current.videoHeight;
              ctx?.drawImage(videoRef.current, 0, 0);
              
              canvasRef.current.toBlob(async (blob) => {
                if (blob) {
                  const data = await blobToBase64(blob);
                  sessionRef.current.sendRealtimeInput({
                    media: { data, mimeType: 'image/jpeg' }
                  });
                }
              }, 'image/jpeg', 0.6);
            }
          }, 1000);
        }
      } catch (err) {
        console.error("Camera access failed", err);
      }
    } else {
      setIsCameraOn(false);
      if (frameIntervalRef.current) clearInterval(frameIntervalRef.current);
      const stream = videoRef.current?.srcObject as MediaStream;
      stream?.getTracks().forEach(t => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    }
  };

  return (
    <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-900/95 backdrop-blur-xl text-white overflow-hidden p-6 rounded-3xl animate-in fade-in zoom-in duration-300">
      <div className="absolute top-6 right-6">
        <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
          <i className="fa-solid fa-xmark text-xl"></i>
        </button>
      </div>

      <div className="w-full max-w-md flex flex-col items-center gap-8">
        <div className="relative">
          <div className={`w-48 h-48 rounded-full flex items-center justify-center relative overflow-hidden transition-all duration-500 ${isActive ? 'scale-110 shadow-[0_0_50px_rgba(79,70,229,0.4)]' : 'scale-100'}`}>
            {isCameraOn ? (
              <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover rounded-full" />
            ) : (
              <div className="w-full h-full bg-indigo-600/20 flex items-center justify-center border-2 border-indigo-500/30">
                <i className={`fa-solid fa-microphone text-5xl transition-all duration-300 ${isActive ? 'text-indigo-400' : 'text-slate-600'}`}></i>
              </div>
            )}
            
            {isActive && (
              <div className="absolute inset-0 rounded-full border-4 border-indigo-500/50 animate-ping"></div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </div>

        <div className="text-center space-y-2">
          <h2 className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-indigo-400 to-purple-400">
            {isActive ? "Gemini is listening..." : "Connecting..."}
          </h2>
          <p className="text-slate-400 text-sm">
            Speak naturally. Your assistant can see and hear you.
          </p>
        </div>

        {error && (
          <div className="bg-red-500/20 text-red-400 p-3 rounded-lg text-xs border border-red-500/30">
            {error}
          </div>
        )}

        <div className="flex gap-4">
          <button 
            onClick={toggleCamera}
            className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${isCameraOn ? 'bg-white text-slate-900 shadow-lg' : 'bg-white/10 text-white border border-white/20 hover:bg-white/20'}`}
          >
            <i className={`fa-solid ${isCameraOn ? 'fa-video' : 'fa-video-slash'}`}></i>
          </button>
          <button 
            onClick={onClose}
            className="w-14 h-14 rounded-full bg-red-500 flex items-center justify-center text-white shadow-lg hover:bg-red-600 transition-all hover:scale-105 active:scale-95"
          >
            <i className="fa-solid fa-phone-slash"></i>
          </button>
        </div>
      </div>
    </div>
  );
};

export default LiveSession;
