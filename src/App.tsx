import React, { useState, useRef, useEffect } from 'react';
import { Play, Loader2, Sparkles, Code2, Gamepad2, RotateCcw, Trash2, Send, ImagePlus } from 'lucide-react';
import { GoogleGenAI } from '@google/genai';

const DEFAULT_CODE = `const config = {
    type: Phaser.AUTO,
    width: 800,
    height: 600,
    parent: 'game-container',
    physics: {
        default: 'arcade',
        arcade: {
            gravity: { y: 200 }
        }
    },
    scene: {
        preload: preload,
        create: create
    }
};

const game = new Phaser.Game(config);

function preload ()
{
    this.load.setBaseURL('https://labs.phaser.io');

    this.load.image('sky', 'assets/skies/space3.png');
    this.load.image('logo', 'assets/sprites/phaser3-logo.png');
    this.load.image('red', 'assets/particles/red.png');
}

function create ()
{
    this.add.image(400, 300, 'sky');

    const particles = this.add.particles(0, 0, 'red', {
        speed: 100,
        scale: { start: 1, end: 0 },
        blendMode: 'ADD'
    });

    const logo = this.physics.add.image(400, 100, 'logo');

    logo.setVelocity(100, 200);
    logo.setBounce(1, 1);
    logo.setCollideWorldBounds(true);

    particles.startFollow(logo);
}`;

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
    window.onerror = function(msg, url, lineNo, columnNo, error) {
      const overlay = document.getElementById('error-overlay');
      overlay.style.display = 'block';
      overlay.innerText = 'Runtime Error: ' + msg;
      return false;
    };
    window.UPLOADED_ASSETS = ${JSON.stringify(assetsMap)};
    try {
      ${gameCode}
    } catch (err) {
      const overlay = document.getElementById('error-overlay');
      overlay.style.display = 'block';
      overlay.innerText = 'Initialization Error: ' + err.message;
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
}

export default function App() {
  const [code, setCode] = useState(DEFAULT_CODE);
  const [uploadedAssets, setUploadedAssets] = useState<{key: string, name: string, dataUrl: string}[]>([]);
  const [previewSrc, setPreviewSrc] = useState(generateHtml(DEFAULT_CODE));
  const [messages, setMessages] = useState<Message[]>([
    { id: '1', role: 'assistant', content: 'Hello! I am your Phaser AI assistant. Describe the game or changes you want to make, and I will generate the code for you. You can also upload images to use in your game!' }
  ]);
  const [chatInput, setChatInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationTime, setGenerationTime] = useState(0);
  const [activeTab, setActiveTab] = useState<'chat' | 'code' | 'preview'>('chat');
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const handleRun = () => {
    setPreviewSrc(generateHtml(code, uploadedAssets));
    if (window.innerWidth < 1024) {
      setActiveTab('preview');
    }
  };

  const handleReset = () => {
    if (confirm('Are you sure you want to reset the code to the default template?')) {
      setCode(DEFAULT_CODE);
      setUploadedAssets([]);
      setPreviewSrc(generateHtml(DEFAULT_CODE));
    }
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
      setMessages([{ id: Date.now().toString(), role: 'assistant', content: 'Chat cleared. How can I help you?' }]);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      const key = `asset_${uploadedAssets.length + 1}`;
      setUploadedAssets(prev => {
        const newAssets = [...prev, { key, name: file.name, dataUrl }];
        // Update preview with new assets so they are available in window.UPLOADED_ASSETS
        setPreviewSrc(generateHtml(code, newAssets));
        return newAssets;
      });
      
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: 'assistant',
        content: `Image '${file.name}' uploaded successfully! You can now ask me to use it in the game.`
      }]);
    };
    reader.readAsDataURL(file);
    
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const target = e.target as HTMLTextAreaElement;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const newCode = code.substring(0, start) + '    ' + code.substring(end);
      setCode(newCode);
      setTimeout(() => {
        target.selectionStart = target.selectionEnd = start + 4;
      }, 0);
    }
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || isGenerating) return;

    const userMsg = chatInput.trim();
    setChatInput('');
    setMessages(prev => [...prev, { id: Date.now().toString(), role: 'user', content: userMsg }]);
    setIsGenerating(true);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      const assetsInfo = uploadedAssets.length > 0 
        ? `\nThe user has uploaded custom images. They are available in the global window.UPLOADED_ASSETS object.\nTo load them in preload(), use: \n${uploadedAssets.map(a => `this.load.image('${a.key}', window.UPLOADED_ASSETS['${a.key}']); // ${a.name}`).join('\n')}\n\nCRITICAL: If the user wants to create an HTML5 animation from an uploaded image, you MUST load it as a spritesheet instead of an image. Example:\nthis.load.spritesheet('asset_1', window.UPLOADED_ASSETS['asset_1'], { frameWidth: 32, frameHeight: 32 });\nThen create the animation using this.anims.create(). Guess the frameWidth and frameHeight if not provided, or ask the user to specify them.\n`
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

      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error("The request timed out after 10 minutes. Please try again with a simpler request."));
        }, 600000);
      });

      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-3.1-pro-preview',
          contents: prompt,
          config: {
            temperature: 0.2,
          }
        }),
        timeoutPromise
      ]) as any;

      const responseText = response.text || '';
      const match = responseText.match(/```(?:javascript|js)?\n([\s\S]*?)```/);
      const newCode = match ? match[1].trim() : responseText.trim();

      setCode(newCode);
      setPreviewSrc(generateHtml(newCode, uploadedAssets));
      
      setMessages(prev => [...prev, { 
        id: Date.now().toString(), 
        role: 'assistant', 
        content: 'I have updated the code based on your request. The preview has been refreshed.' 
      }]);
      
      if (window.innerWidth < 1024) {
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
          <button 
            onClick={handleReset}
            className="hidden lg:flex items-center gap-2 px-3 py-1.5 hover:bg-[#24283b] text-[#a9b1d6] text-sm font-medium rounded-md transition-colors"
            title="Reset to default template"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
          <button 
            onClick={handleDownloadCode}
            className="flex items-center gap-2 px-4 lg:px-5 py-1.5 lg:py-2 bg-[#e0af68] hover:bg-[#f0c078] text-[#0f111a] text-sm font-bold rounded-md transition-colors shadow-lg shadow-[#e0af68]/20"
            title="Download Code"
          >
            <Code2 className="w-4 h-4 fill-current" />
            Download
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
        {/* Left Panel: Chat */}
        <div className={`w-full lg:w-1/4 lg:min-w-[320px] lg:max-w-[400px] flex-col border-r border-[#292e42] bg-[#1a1d27] ${activeTab === 'chat' ? 'flex' : 'hidden lg:flex'}`}>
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
                    : 'bg-[#24283b] text-[#c0caf5] rounded-tl-sm border border-[#292e42]'
                }`}>
                  {m.content}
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
                  <img src={asset.dataUrl} alt={asset.name} className="h-12 w-12 object-cover rounded-md border border-[#292e42]" />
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
                accept="image/*"
                className="hidden"
                ref={fileInputRef}
                onChange={handleFileUpload}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-2.5 bg-[#24283b] hover:bg-[#292e42] text-[#a9b1d6] rounded-lg transition-colors border border-[#292e42]"
                title="Upload Image"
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

        {/* Center Panel: Code Editor */}
        <div className={`w-full lg:w-2/5 lg:min-w-[400px] flex-col border-r border-[#292e42] ${activeTab === 'code' ? 'flex' : 'hidden lg:flex'}`}>
          <div className="px-4 py-3 border-b border-[#292e42] flex items-center gap-2 text-sm font-semibold text-[#c0caf5] bg-[#1a1d27]">
            <Code2 className="w-4 h-4 text-[#9ece6a]" />
            game.js
          </div>
          <div className="flex-1 relative bg-[#1a1b26]">
            <textarea
              value={code}
              onChange={e => setCode(e.target.value)}
              onKeyDown={handleKeyDown}
              className="absolute inset-0 w-full h-full bg-transparent text-[#c0caf5] font-mono text-[13px] leading-relaxed p-4 resize-none focus:outline-none custom-scrollbar"
              spellCheck={false}
            />
          </div>
        </div>

        {/* Right Panel: Preview */}
        <div className={`w-full lg:flex-1 lg:min-w-[300px] flex-col bg-[#000000] ${activeTab === 'preview' ? 'flex' : 'hidden lg:flex'}`}>
          <div className="px-4 py-3 border-b border-[#292e42] flex items-center gap-2 text-sm font-semibold text-[#c0caf5] bg-[#1a1d27]">
            <Play className="w-4 h-4 text-[#e0af68]" />
            Live Preview
          </div>
          <div className="flex-1 relative bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAiIGhlaWdodD0iMjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGNpcmNsZSBjeD0iMiIgY3k9IjIiIHI9IjEiIGZpbGw9IiMzMzMiLz48L3N2Zz4=')]">
            <iframe
              srcDoc={previewSrc}
              title="Game Preview"
              className="absolute inset-0 w-full h-full border-none"
              sandbox="allow-scripts allow-same-origin"
            />
          </div>
        </div>
      </main>

      {/* Mobile Tab Bar */}
      <div className="lg:hidden flex border-t border-[#292e42] bg-[#1a1d27] z-10">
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
    </div>
  );
}
