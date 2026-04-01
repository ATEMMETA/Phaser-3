import React, { useState, useRef, useEffect } from 'react';
import { Play, Loader2, Sparkles, Code2, Gamepad2, RotateCcw, Trash2, Send, ImagePlus, Download, SplitSquareHorizontal, Music, Terminal, Maximize2, X, Wrench, Camera } from 'lucide-react';
import { GoogleGenAI } from '@google/genai';
import Editor, { DiffEditor } from '@monaco-editor/react';
import { Panel, Group, Separator } from 'react-resizable-panels';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import ReactMarkdown from 'react-markdown';
import { DEFAULT_CODE } from './templates';

const generateHtml = (gameCode: string, assets: {key: string, dataUrl: string}[] = []) => {
  const assetsMap = assets.reduce((acc, asset) => {
    acc[asset.key] = asset.dataUrl;
    return acc;
  }, {} as Record<string, string>);

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <script src="https://cdnjs.cloudflare.com/ajax/libs/phaser/3.88.2/phaser.min.js"></script>
  <style>
    body { 
      margin: 0; 
      padding: 0; 
      overflow: hidden; 
      background-color: #000; 
      display: flex; 
      justify-content: center; 
      align-items: center; 
      height: 100vh; 
      color: white; 
      font-family: sans-serif; 
    }
    canvas { 
      max-width: 100%; 
      max-height: 100%; 
      object-fit: contain; 
    }
    #error-overlay {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      background: rgba(247, 118, 142, 0.9);
      color: white;
      padding: 20px;
      font-family: monospace;
      z-index: 9999;
      display: none;
      white-space: pre-wrap;
    }
  </style>
</head>
<body>
  <div id="error-overlay"></div>
  <div id="game-container"></div>
  <script>
    // Console interception
    const originalLog = console.log;
    const originalWarn = console.warn;
    const originalError = console.error;
    
    function safeStringify(obj) {
      try {
        return typeof obj === 'object' ? JSON.stringify(obj) : String(obj);
      } catch (e) {
        return '[Object]';
      }
    }
    
    console.log = function(...args) {
      window.parent.postMessage({ type: 'CONSOLE_LOG', level: 'log', message: args.map(safeStringify).join(' ') }, '*');
      originalLog.apply(console, args);
    };
    console.warn = function(...args) {
      window.parent.postMessage({ type: 'CONSOLE_LOG', level: 'warn', message: args.map(safeStringify).join(' ') }, '*');
      originalWarn.apply(console, args);
    };
    console.error = function(...args) {
      window.parent.postMessage({ type: 'CONSOLE_LOG', level: 'error', message: args.map(safeStringify).join(' ') }, '*');
      originalError.apply(console, args);
    };

    let errorSent = false;
    window.onerror = function(msg, url, lineNo, columnNo, error) {
      const overlay = document.getElementById('error-overlay');
      overlay.style.display = 'block';
      overlay.innerText = 'Runtime Error: ' + msg;
      if (!errorSent) {
        window.parent.postMessage({ type: 'PHASER_ERROR', message: msg }, '*');
        errorSent = true;
      }
      return false;
    };
    window.UPLOADED_ASSETS = ${JSON.stringify(assetsMap)};
    try {
      ${gameCode}
    } catch (err) {
      const overlay = document.getElementById('error-overlay');
      overlay.style.display = 'block';
      overlay.innerText = 'Initialization Error: ' + err.message;
      if (!errorSent) {
        window.parent.postMessage({ type: 'PHASER_ERROR', message: err.message }, '*');
        errorSent = true;
      }
    }
  </script>
</body>
</html>
`;
};

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isError?: boolean;
  errorMessage?: string;
}

interface LogEntry {
  id: string;
  level: 'log' | 'warn' | 'error';
  message: string;
  time: string;
}

export default function App() {
  const [code, setCode] = useState(() => localStorage.getItem('phaser_code') || DEFAULT_CODE);
  const [originalCode, setOriginalCode] = useState(() => localStorage.getItem('phaser_code') || DEFAULT_CODE);
  const [isDiffView, setIsDiffView] = useState(false);
  const [uploadedAssets, setUploadedAssets] = useState<{key: string, name: string, dataUrl: string, type: 'image' | 'audio'}[]>(() => {
    const saved = localStorage.getItem('phaser_assets');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) { return []; }
    }
    return [];
  });
  const [previewSrc, setPreviewSrc] = useState(generateHtml(localStorage.getItem('phaser_code') || DEFAULT_CODE));
  const [iframeKey, setIframeKey] = useState(Date.now());
  const [messages, setMessages] = useState<Message[]>(() => {
    const saved = localStorage.getItem('phaser_messages');
    return saved ? JSON.parse(saved) : [
      { id: '1', role: 'assistant', content: 'Hello! I am your Phaser AI assistant. Describe the game or changes you want to make, and I will generate the code for you. You can also upload images and audio to use in your game!' }
    ];
  });
  const [chatInput, setChatInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationTime, setGenerationTime] = useState(0);
  const [activeTab, setActiveTab] = useState<'chat' | 'code' | 'preview'>('chat');
  const [isMobile, setIsMobile] = useState(window.innerWidth < 1024);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showConsole, setShowConsole] = useState(false);
  const [templateIdea, setTemplateIdea] = useState('');
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    localStorage.setItem('phaser_code', code);
  }, [code]);

  useEffect(() => {
    localStorage.setItem('phaser_messages', JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem('phaser_assets', JSON.stringify(uploadedAssets));
    } catch (e) {
      console.warn('Could not save assets to localStorage (quota exceeded)');
    }
  }, [uploadedAssets]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating, activeTab]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isGenerating) {
      setGenerationTime(0);
      interval = setInterval(() => {
        setGenerationTime(prev => prev + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isGenerating]);

  // Listen for runtime errors and console logs from iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'PHASER_ERROR') {
        setMessages(prev => {
          // Prevent duplicate error messages
          const lastMsg = prev[prev.length - 1];
          if (lastMsg && lastMsg.content.includes(event.data.message)) return prev;
          
          return [...prev, {
            id: Date.now().toString(),
            role: 'assistant',
            content: `I noticed a runtime error in the game: \`${event.data.message}\`. Would you like me to fix it?`,
            isError: true,
            errorMessage: event.data.message
          }];
        });
      } else if (event.data?.type === 'CONSOLE_LOG') {
        setLogs(prev => [...prev, {
          id: Date.now().toString() + Math.random().toString(),
          level: event.data.level,
          message: event.data.message,
          time: new Date().toLocaleTimeString()
        }]);
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleRun = () => {
    setLogs([]);
    setPreviewSrc(generateHtml(code, uploadedAssets));
    setIframeKey(Date.now());
    if (isMobile) {
      setActiveTab('preview');
    }
  };

  const handleReset = () => {
    if (confirm('Are you sure you want to reset the code to the default template?')) {
      setCode(DEFAULT_CODE);
      setOriginalCode(DEFAULT_CODE);
      setUploadedAssets([]);
      setPreviewSrc(generateHtml(DEFAULT_CODE));
      setIframeKey(Date.now());
    }
  };

  const handleGenerateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!templateIdea.trim() || isGenerating) return;
    
    const idea = templateIdea.trim();
    setTemplateIdea('');
    
    if (confirm(`Generate new game from idea: "${idea}"? This will replace your current code.`)) {
      setMessages([{ id: Date.now().toString(), role: 'user', content: `Generate a complete Phaser 3 game based on this idea: ${idea}` }]);
      setIsGenerating(true);
      
      try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const prompt = `
You are an expert Phaser 3 game developer.
The user wants to create a new Phaser 3 game from scratch based on this idea: "${idea}"

Please provide the complete JavaScript code for the game.
Ensure the code is valid Phaser 3 code.
The game should attach to a div with id 'game-container' or just use Phaser.AUTO.

CRITICAL PHASER 3 API RULES:
1. \`fillGradientStyle\` is ONLY available on \`Graphics\` objects, NOT on \`Rectangle\` or other \`Shape\` objects. For Shapes, use \`setFillStyle(color, alpha)\`.
2. If you need gradients, use a \`Graphics\` object and its \`fillGradientStyle\` method, then \`fillRect\`.
3. In Phaser 3.60+, \`this.add.particles(x, y, texture, config)\` is the correct signature for creating a particle emitter.

You can use assets from https://labs.phaser.io/assets/
Common assets:
- image: 'skies/space3.png', 'sprites/phaser3-logo.png', 'particles/red.png', 'sprites/bomb.png', 'sprites/star.png', 'sprites/platform.png'
- spritesheet: 'sprites/dude.png' (frameWidth: 32, frameHeight: 48)

Return ONLY the JavaScript code inside a \`\`\`javascript block. Do not include any other explanations.
`;

        const responseStream = await ai.models.generateContentStream({
          model: 'gemini-3.1-pro-preview',
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: { temperature: 0.4 }
        });

        let fullText = '';
        let extractedCode = DEFAULT_CODE;

        for await (const chunk of responseStream) {
          fullText += chunk.text;
          const match = fullText.match(/\`\`\`(?:javascript|js)?\n([\s\S]*?)(?:\`\`\`|$)/);
          if (match) {
            extractedCode = match[1].trim();
            setCode(extractedCode);
          }
        }

        const finalMatch = fullText.match(/\`\`\`(?:javascript|js)?\n([\s\S]*?)\`\`\`/);
        if (finalMatch) {
          extractedCode = finalMatch[1].trim();
          setCode(extractedCode);
        }

        setOriginalCode(extractedCode);
        setPreviewSrc(generateHtml(extractedCode, uploadedAssets));
        setIframeKey(Date.now());
        
        setMessages(prev => [...prev, { 
          id: Date.now().toString(), 
          role: 'assistant', 
          content: `I have generated a new game based on your idea: "${idea}".` 
        }]);
        
        if (isMobile) {
          setActiveTab('preview');
        }
      } catch (error: any) {
        console.error('AI Error:', error);
        setMessages(prev => [...prev, { 
          id: Date.now().toString(), 
          role: 'assistant', 
          content: `Error generating template: ${error.message}` 
        }]);
      } finally {
        setIsGenerating(false);
      }
    }
  };

  const handleExportProject = async () => {
    const zip = new JSZip();
    
    // package.json
    zip.file('package.json', JSON.stringify({
      name: "phaser-ai-game",
      version: "1.0.0",
      type: "module",
      scripts: {
        "dev": "vite",
        "build": "vite build",
        "preview": "vite preview"
      },
      dependencies: {
        "phaser": "^3.88.2"
      },
      devDependencies: {
        "vite": "^5.0.0"
      }
    }, null, 2));

    // index.html
    zip.file('index.html', `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Phaser Game</title>
    <style>
      body { margin: 0; padding: 0; background-color: #000; overflow: hidden; display: flex; justify-content: center; align-items: center; height: 100vh; }
      canvas { max-width: 100%; max-height: 100%; object-fit: contain; }
    </style>
  </head>
  <body>
    <div id="game-container"></div>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>`);

    // src/main.js
    let finalCode = code;
    if (uploadedAssets.length > 0) {
      const assetsObj = uploadedAssets.reduce((acc, asset) => {
        acc[asset.key] = asset.dataUrl;
        return acc;
      }, {} as Record<string, string>);
      finalCode = `window.UPLOADED_ASSETS = ${JSON.stringify(assetsObj)};\n\n` + finalCode;
    }
    
    zip.file('src/main.js', `import Phaser from 'phaser';\n\n${finalCode}`);

    const content = await zip.generateAsync({ type: 'blob' });
    saveAs(content, 'phaser-project.zip');
  };

  const handleDownloadCode = () => {
    const fullHtml = generateHtml(code, uploadedAssets);
    const blob = new Blob([fullHtml], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'phaser-game.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClearChat = () => {
    if (confirm('Clear chat history?')) {
      const initialMsg = [{ id: Date.now().toString(), role: 'assistant', content: 'Chat cleared. How can I help you?' }];
      setMessages(initialMsg as Message[]);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isAudio = file.type.startsWith('audio/');
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      const key = `asset_${uploadedAssets.length + 1}`;
      setUploadedAssets(prev => {
        const newAssets = [...prev, { key, name: file.name, dataUrl, type: (isAudio ? 'audio' : 'image') as 'audio' | 'image' }];
        setPreviewSrc(generateHtml(code, newAssets));
        setIframeKey(Date.now());
        return newAssets;
      });
      
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: 'assistant',
        content: `${isAudio ? 'Audio' : 'Image'} '${file.name}' uploaded successfully! You can now ask me to use it in the game.`
      }]);
    };
    reader.readAsDataURL(file);
    
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const submitChat = async (userMsg: string) => {
    if (isGenerating) return;

    setMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', content: userMsg }]);
    setIsGenerating(true);
    setOriginalCode(code); // Save current code as original before AI modifies it

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const assetsInfo = uploadedAssets.length > 0 
        ? `\nThe user has uploaded custom assets. They are available in the global window.UPLOADED_ASSETS object.\nTo load them in preload(), use: \n${uploadedAssets.map(a => `this.load.${a.type === 'audio' ? 'audio' : 'image'}('${a.key}', window.UPLOADED_ASSETS['${a.key}']); // ${a.name}`).join('\n')}\n\nCRITICAL: If the user wants to create an HTML5 animation from an uploaded image, you MUST load it as a spritesheet instead of an image. Example:\nthis.load.spritesheet('asset_1', window.UPLOADED_ASSETS['asset_1'], { frameWidth: 32, frameHeight: 32 });\nThen create the animation using this.anims.create(). Guess the frameWidth and frameHeight if not provided, or ask the user to specify them.\nFor audio, play it using: this.sound.add('asset_key').play();\n`
        : '';

      const prompt = `
You are an expert Phaser 3 game developer.
The user wants to modify the following Phaser 3 game code.

CURRENT CODE:
\`\`\`javascript
${code}
\`\`\`

USER REQUEST: ${userMsg}
${assetsInfo}
Please provide the complete, updated JavaScript code for the game.
Ensure the code is valid Phaser 3 code.
The game should attach to a div with id 'game-container' or just use Phaser.AUTO.

CRITICAL PHASER 3 API RULES:
1. \`fillGradientStyle\` is ONLY available on \`Graphics\` objects, NOT on \`Rectangle\` or other \`Shape\` objects. For Shapes, use \`setFillStyle(color, alpha)\`.
2. If you need gradients, use a \`Graphics\` object and its \`fillGradientStyle\` method, then \`fillRect\`.
3. In Phaser 3.60+, \`this.add.particles(x, y, texture, config)\` is the correct signature for creating a particle emitter.

You can use assets from https://labs.phaser.io/assets/
Common assets:
- image: 'skies/space3.png', 'sprites/phaser3-logo.png', 'particles/red.png', 'sprites/bomb.png', 'sprites/star.png', 'sprites/platform.png'
- spritesheet: 'sprites/dude.png' (frameWidth: 32, frameHeight: 48)

Return ONLY the JavaScript code inside a \`\`\`javascript block. Do not include any other explanations.
`;

      // Build conversation history for context
      let recentMessages = messages.filter(m => m.id !== '1');
      
      // Limit to last 10 messages to avoid token limits
      if (recentMessages.length > 10) {
        recentMessages = recentMessages.slice(recentMessages.length - 10);
      }
      
      // Ensure the history starts with a 'user' message
      if (recentMessages.length > 0 && recentMessages[0].role === 'assistant') {
        recentMessages = recentMessages.slice(1);
      }

      // Ensure alternating roles
      const historyContents: { role: string, parts: { text: string }[] }[] = [];
      let lastRole = '';
      for (const m of recentMessages) {
        const role = m.role === 'assistant' ? 'model' : 'user';
        if (role === lastRole) {
          historyContents[historyContents.length - 1].parts[0].text += '\n\n' + m.content;
        } else {
          historyContents.push({
            role: role,
            parts: [{ text: m.content }]
          });
          lastRole = role;
        }
      }

      const contents = [...historyContents];
      if (contents.length > 0 && contents[contents.length - 1].role === 'user') {
        contents[contents.length - 1].parts[0].text += '\n\n' + prompt;
      } else {
        contents.push({ role: 'user', parts: [{ text: prompt }] });
      }

      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error("The request timed out after 10 minutes. Please try again with a simpler request."));
        }, 600000);
      });

      const responseStreamPromise = ai.models.generateContentStream({
        model: 'gemini-3.1-pro-preview',
        contents: contents as any,
        config: {
          temperature: 0.2,
        }
      });

      const responseStream = await Promise.race([responseStreamPromise, timeoutPromise]) as any;

      let fullText = '';
      let extractedCode = code;

      for await (const chunk of responseStream) {
        fullText += chunk.text;
        
        // Try to extract code block on the fly to update editor
        const match = fullText.match(/\`\`\`(?:javascript|js)?\n([\s\S]*?)(?:\`\`\`|$)/);
        if (match) {
          extractedCode = match[1].trim();
          setCode(extractedCode);
        }
      }

      // Final extraction to ensure we got it right
      const finalMatch = fullText.match(/\`\`\`(?:javascript|js)?\n([\s\S]*?)\`\`\`/);
      if (finalMatch) {
        extractedCode = finalMatch[1].trim();
        setCode(extractedCode);
      }

      // Auto-run after generation
      setPreviewSrc(generateHtml(extractedCode, uploadedAssets));
      setIframeKey(Date.now());
      
      setMessages(prev => [...prev, { 
        id: Date.now().toString(), 
        role: 'assistant', 
        content: 'I have updated the code based on your request. The preview has been refreshed automatically.' 
      }]);
      
      if (isMobile) {
        setActiveTab('preview');
      }
    } catch (error: any) {
      console.error('AI Error:', error);
      setMessages(prev => [...prev, { 
        id: Date.now().toString(), 
        role: 'assistant', 
        content: `Error generating code: ${error.message}` 
      }]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isGenerating) return;
    const userMsg = chatInput.trim();
    setChatInput('');
    await submitChat(userMsg);
  };

  const handleFixError = (errorMessage: string) => {
    submitChat(`Fix the runtime error: ${errorMessage}`);
  };

  const handleExplainCode = async () => {
    if (isGenerating) return;
    
    const userMsg = "Please explain how this code works.";
    setMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', content: userMsg }]);
    setIsGenerating(true);
    
    if (isMobile) {
      setActiveTab('chat');
    }

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const prompt = `
You are an expert Phaser 3 game developer.
Please explain the following Phaser 3 game code in a clear, concise way. Break down the main components (preload, create, update) and explain what they do.

CURRENT CODE:
\`\`\`javascript
${code}
\`\`\`

Return ONLY the explanation in markdown format. Do not return any code blocks containing the full code.
`;

      const contents = [
        { role: 'user', parts: [{ text: prompt }] }
      ];

      const responseStream = await ai.models.generateContentStream({
        model: 'gemini-3.1-pro-preview',
        contents: contents as any,
      });

      let fullText = '';
      const messageId = Date.now().toString();
      
      setMessages(prev => [...prev, { id: messageId, role: 'assistant', content: '' }]);

      for await (const chunk of responseStream) {
        fullText += chunk.text;
        setMessages(prev => prev.map(m => m.id === messageId ? { ...m, content: fullText } : m));
      }

    } catch (error: any) {
      console.error('AI Error:', error);
      setMessages(prev => [...prev, { 
        id: Date.now().toString(), 
        role: 'assistant', 
        content: `Error generating explanation: ${error.message}` 
      }]);
    } finally {
      setIsGenerating(false);
    }
  };

  const ChatPanel = () => (
    <div className="flex flex-col h-full bg-[#1a1d27]">
      <div className="px-4 py-3 border-b border-[#292e42] flex items-center justify-between text-sm font-semibold text-[#c0caf5]">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#bb9af7]" />
          AI Assistant
        </div>
        <button onClick={handleClearChat} className="text-[#565f89] hover:text-[#f7768e] transition-colors" title="Clear Chat">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
      
      <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
        {messages.map(m => (
          <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
            <div className={`max-w-[90%] p-3 rounded-xl text-sm leading-relaxed ${
              m.role === 'user' 
                ? 'bg-[#7aa2f7] text-[#0f111a] rounded-tr-sm' 
                : 'bg-[#24283b] text-[#c0caf5] rounded-tl-sm border border-[#292e42] markdown-body'
            }`}>
              {m.role === 'assistant' ? (
                <>
                  <ReactMarkdown>{m.content}</ReactMarkdown>
                  {m.isError && m.errorMessage && (
                    <button
                      onClick={() => handleFixError(m.errorMessage!)}
                      disabled={isGenerating}
                      className="mt-3 flex items-center gap-1.5 px-3 py-1.5 bg-[#f7768e]/10 hover:bg-[#f7768e]/20 text-[#f7768e] rounded-md text-xs font-medium transition-colors border border-[#f7768e]/30 disabled:opacity-50"
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      Fix This Error
                    </button>
                  )}
                </>
              ) : (
                m.content
              )}
            </div>
          </div>
        ))}
        {isGenerating && (
          <div className="flex items-center gap-3 text-sm text-[#bb9af7] bg-[#24283b]/50 p-3 rounded-xl rounded-tl-sm border border-[#292e42] w-fit">
            <Loader2 className="w-4 h-4 animate-spin" />
            Writing code... ({generationTime}s)
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Uploaded Assets Preview */}
      {uploadedAssets.length > 0 && (
        <div className="px-4 py-2 border-t border-[#292e42] bg-[#1a1d27] flex gap-2 overflow-x-auto custom-scrollbar">
          {uploadedAssets.map(asset => (
            <div key={asset.key} className="relative group shrink-0">
              {asset.type === 'image' ? (
                <img src={asset.dataUrl} alt={asset.name} className="h-12 w-12 object-cover rounded-md border border-[#292e42]" />
              ) : (
                <div className="h-12 w-12 flex items-center justify-center bg-[#24283b] rounded-md border border-[#292e42]">
                  <Music className="w-6 h-6 text-[#bb9af7]" />
                </div>
              )}
              <button 
                onClick={() => setUploadedAssets(prev => prev.filter(a => a.key !== asset.key))}
                className="absolute -top-1.5 -right-1.5 bg-[#f7768e] text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <Trash2 className="w-3 h-3" />
              </button>
              <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-[10px] text-white truncate px-1 rounded-b-md text-center">
                {asset.key}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="p-4 border-t border-[#292e42] bg-[#1a1d27]">
        <form onSubmit={handleChatSubmit} className="relative flex items-center gap-2">
          <input
            type="file"
            accept="image/*,audio/*"
            className="hidden"
            ref={fileInputRef}
            onChange={handleFileUpload}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="p-2.5 bg-[#24283b] hover:bg-[#292e42] text-[#a9b1d6] rounded-lg transition-colors border border-[#292e42]"
            title="Upload Image or Audio"
          >
            <ImagePlus className="w-5 h-5" />
          </button>
          <div className="relative flex-1">
            <input
              type="text"
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              placeholder="Ask AI to update game..."
              className="w-full bg-[#24283b] border border-[#292e42] rounded-lg pl-4 pr-10 py-2.5 text-sm text-[#c0caf5] placeholder-[#565f89] focus:outline-none focus:border-[#7aa2f7] focus:ring-1 focus:ring-[#7aa2f7] transition-all shadow-inner"
            />
            <button 
              type="submit" 
              disabled={isGenerating || !chatInput.trim()} 
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 bg-[#7aa2f7] hover:bg-[#8caaee] rounded-md text-[#0f111a] disabled:opacity-50 disabled:bg-[#292e42] disabled:text-[#565f89] transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  const CodePanel = () => (
    <div className="flex flex-col h-full bg-[#1a1b26]">
      <div className="px-4 py-3 border-b border-[#292e42] flex items-center justify-between text-sm font-semibold text-[#c0caf5] bg-[#1a1d27]">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-[#9ece6a]" />
          game.js
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={handleExplainCode}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors bg-[#24283b] text-[#a9b1d6] hover:bg-[#292e42]"
            title="Explain Code"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Explain
          </button>
          <button 
            onClick={() => setIsDiffView(!isDiffView)}
            className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${isDiffView ? 'bg-[#7aa2f7] text-[#0f111a]' : 'bg-[#24283b] text-[#a9b1d6] hover:bg-[#292e42]'}`}
            title="Toggle Diff View"
          >
            <SplitSquareHorizontal className="w-3.5 h-3.5" />
            Diff
          </button>
        </div>
      </div>
      <div className="flex-1 relative">
        {isDiffView ? (
          <DiffEditor
            height="100%"
            language="javascript"
            theme="vs-dark"
            original={originalCode}
            modified={code}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              wordWrap: 'on',
              scrollBeyondLastLine: false,
              padding: { top: 16, bottom: 16 },
              fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
              renderSideBySide: !isMobile
            }}
          />
        ) : (
          <Editor
            height="100%"
            defaultLanguage="javascript"
            theme="vs-dark"
            value={code}
            onChange={(value) => setCode(value || '')}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              wordWrap: 'on',
              scrollBeyondLastLine: false,
              padding: { top: 16, bottom: 16 },
              fontFamily: "'JetBrains Mono', 'Fira Code', monospace"
            }}
          />
        )}
      </div>
    </div>
  );

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      previewContainerRef.current?.requestFullscreen().catch(err => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      document.exitFullscreen();
    }
  };

  const handleScreenshot = () => {
    if (!previewContainerRef.current) return;
    const iframe = previewContainerRef.current.querySelector('iframe');
    if (iframe && iframe.contentWindow) {
      const canvas = iframe.contentWindow.document.querySelector('canvas');
      if (canvas) {
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const a = document.createElement('a');
          a.href = dataUrl;
          a.download = `phaser-screenshot-${Date.now()}.png`;
          a.click();
        } catch (e) {
          console.error('Could not take screenshot:', e);
          alert('Could not take screenshot. This might be due to cross-origin images drawn on the canvas.');
        }
      } else {
        alert('No game canvas found to screenshot.');
      }
    }
  };

  const PreviewPanel = () => (
    <div className="flex flex-col h-full bg-[#000000] relative">
      <div className="px-4 py-3 border-b border-[#292e42] flex items-center justify-between text-sm font-semibold text-[#c0caf5] bg-[#1a1d27]">
        <div className="flex items-center gap-2">
          <Play className="w-4 h-4 text-[#e0af68]" />
          Live Preview
        </div>
        <div className="flex items-center gap-2">
          <button 
            onClick={handleScreenshot}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors bg-[#24283b] text-[#a9b1d6] hover:bg-[#292e42]"
            title="Take Screenshot"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
          <button 
            onClick={() => setShowConsole(!showConsole)}
            className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors ${showConsole ? 'bg-[#7aa2f7] text-[#0f111a]' : 'bg-[#24283b] text-[#a9b1d6] hover:bg-[#292e42]'}`}
            title="Toggle Console"
          >
            <Terminal className="w-3.5 h-3.5" />
            Console {logs.length > 0 && `(${logs.length})`}
          </button>
          <button 
            onClick={toggleFullscreen}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs transition-colors bg-[#24283b] text-[#a9b1d6] hover:bg-[#292e42]"
            title="Fullscreen"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="flex-1 relative bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9IiMzMzMiLz48L3N2Zz4=')] overflow-hidden flex flex-col">
        <div className="flex-1 relative" ref={previewContainerRef}>
          <iframe
            key={iframeKey}
            srcDoc={previewSrc}
            title="Game Preview"
            className="absolute inset-0 w-full h-full border-none bg-black"
            sandbox="allow-scripts allow-same-origin"
          />
        </div>
        
        {/* Console Panel */}
        {showConsole && (
          <div className="h-1/3 min-h-[150px] bg-[#1a1b26] border-t border-[#292e42] flex flex-col">
            <div className="flex items-center justify-between px-3 py-1.5 bg-[#1a1d27] border-b border-[#292e42]">
              <span className="text-xs font-mono text-[#a9b1d6]">Console Output</span>
              <div className="flex items-center gap-2">
                <button onClick={() => setLogs([])} className="text-xs text-[#565f89] hover:text-[#c0caf5]">Clear</button>
                <button onClick={() => setShowConsole(false)} className="text-[#565f89] hover:text-[#c0caf5]">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2 font-mono text-xs custom-scrollbar">
              {logs.length === 0 ? (
                <div className="text-[#565f89] italic">No console output...</div>
              ) : (
                logs.map(log => (
                  <div key={log.id} className={`py-1 border-b border-[#292e42]/50 flex gap-2 ${
                    log.level === 'error' ? 'text-[#f7768e]' : 
                    log.level === 'warn' ? 'text-[#e0af68]' : 
                    'text-[#c0caf5]'
                  }`}>
                    <span className="text-[#565f89] shrink-0">[{log.time}]</span>
                    <span className="break-all whitespace-pre-wrap">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-screen bg-[#0f111a] text-[#a9b1d6] font-sans">
      {/* Header */}
      <header className="flex items-center justify-between px-4 lg:px-6 py-3 bg-[#1a1d27] border-b border-[#292e42] shadow-sm z-10">
        <div className="flex items-center gap-2 lg:gap-3 text-[#c0caf5]">
          <div className="p-1.5 lg:p-2 bg-[#24283b] rounded-lg">
            <Gamepad2 className="w-5 h-5 lg:w-6 lg:h-6 text-[#7aa2f7]" />
          </div>
          <div>
            <h1 className="text-base lg:text-lg font-bold tracking-wide text-white">Phaser AI Studio</h1>
            <p className="hidden lg:block text-xs text-[#565f89]">HTML5 Game Editor</p>
          </div>
        </div>
        <div className="flex items-center gap-2 lg:gap-3">
          <form onSubmit={handleGenerateTemplate} className="hidden lg:flex items-center bg-[#24283b] rounded-md px-2 py-1 border border-[#292e42]">
            <Sparkles className="w-4 h-4 text-[#bb9af7] mr-2" />
            <input 
              type="text"
              value={templateIdea}
              onChange={e => setTemplateIdea(e.target.value)}
              placeholder="Describe a game idea..."
              className="bg-transparent text-sm text-[#a9b1d6] focus:outline-none w-48 placeholder-[#565f89]"
            />
            <button 
              type="submit" 
              disabled={isGenerating || !templateIdea.trim()} 
              className="ml-2 text-[#7aa2f7] hover:text-[#8caaee] disabled:opacity-50 text-sm font-medium transition-colors"
            >
              Generate
            </button>
          </form>
          
          <button 
            onClick={handleReset}
            className="hidden lg:flex items-center gap-2 px-3 py-1.5 hover:bg-[#24283b] text-[#a9b1d6] text-sm font-medium rounded-md transition-colors"
            title="Reset to default template"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
          
          <button 
            onClick={handleExportProject}
            className="hidden lg:flex items-center gap-2 px-3 py-1.5 hover:bg-[#24283b] text-[#a9b1d6] text-sm font-medium rounded-md transition-colors"
            title="Export as Vite Project"
          >
            <Download className="w-4 h-4" />
            Export Project
          </button>

          <button 
            onClick={handleDownloadCode}
            className="flex items-center gap-2 px-4 lg:px-5 py-1.5 lg:py-2 bg-[#e0af68] hover:bg-[#f0c078] text-[#0f111a] text-sm font-bold rounded-md transition-colors shadow-lg shadow-[#e0af68]/20"
            title="Download HTML"
          >
            <Code2 className="w-4 h-4 fill-current" />
            HTML
          </button>
          <button 
            onClick={handleRun}
            className="flex items-center gap-2 px-4 lg:px-5 py-1.5 lg:py-2 bg-[#7aa2f7] hover:bg-[#8caaee] text-[#0f111a] text-sm font-bold rounded-md transition-colors shadow-lg shadow-[#7aa2f7]/20"
          >
            <Play className="w-4 h-4 fill-current" />
            Run
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="flex flex-1 overflow-hidden relative">
        {isMobile ? (
          // Mobile Layout (Tabs)
          <>
            <div className={`w-full h-full ${activeTab === 'chat' ? 'block' : 'hidden'}`}>
              <ChatPanel />
            </div>
            <div className={`w-full h-full ${activeTab === 'code' ? 'block' : 'hidden'}`}>
              <CodePanel />
            </div>
            <div className={`w-full h-full ${activeTab === 'preview' ? 'block' : 'hidden'}`}>
              <PreviewPanel />
            </div>
          </>
        ) : (
          // Desktop Layout (Resizable Panels)
          <Group orientation="horizontal" className="w-full h-full">
            <Panel defaultSize={25} minSize={20} className="border-r border-[#292e42]">
              <ChatPanel />
            </Panel>
            <Separator className="w-1.5 bg-[#1a1d27] hover:bg-[#7aa2f7] cursor-col-resize transition-colors" />
            <Panel defaultSize={40} minSize={20} className="border-r border-[#292e42]">
              <CodePanel />
            </Panel>
            <Separator className="w-1.5 bg-[#1a1d27] hover:bg-[#7aa2f7] cursor-col-resize transition-colors" />
            <Panel defaultSize={35} minSize={20}>
              <PreviewPanel />
            </Panel>
          </Group>
        )}
      </main>

      {/* Mobile Tab Bar */}
      {isMobile && (
        <div className="flex border-t border-[#292e42] bg-[#1a1d27] z-10">
          <button 
            onClick={() => setActiveTab('chat')} 
            className={`flex-1 py-3 flex flex-col justify-center items-center gap-1 text-xs font-medium ${activeTab === 'chat' ? 'text-[#7aa2f7]' : 'text-[#565f89]'}`}
          >
            <Sparkles className="w-5 h-5" /> Chat
          </button>
          <button 
            onClick={() => setActiveTab('code')} 
            className={`flex-1 py-3 flex flex-col justify-center items-center gap-1 text-xs font-medium ${activeTab === 'code' ? 'text-[#9ece6a]' : 'text-[#565f89]'}`}
          >
            <Code2 className="w-5 h-5" /> Code
          </button>
          <button 
            onClick={() => setActiveTab('preview')} 
            className={`flex-1 py-3 flex flex-col justify-center items-center gap-1 text-xs font-medium ${activeTab === 'preview' ? 'text-[#e0af68]' : 'text-[#565f89]'}`}
          >
            <Play className="w-5 h-5" /> Preview
          </button>
        </div>
      )}
    </div>
  );
}
