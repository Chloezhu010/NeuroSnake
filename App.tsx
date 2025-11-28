import React, { useEffect, useRef, useState, useCallback } from 'react';
import { gestureService } from './services/gestureService';
import { GameStatus, Direction, Point } from './types';
import { 
  BOARD_SIZE, 
  CELL_SIZE, 
  GRID_SIZE, 
  TICK_RATE_MS, 
  CAMERA_HEIGHT, 
  CAMERA_WIDTH, 
} from './constants';

const getRandomPosition = (): Point => {
  return {
    x: Math.floor(Math.random() * GRID_SIZE),
    y: Math.floor(Math.random() * GRID_SIZE),
  };
};

// Hand connections for drawing skeleton
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // Index
  [5, 9], [9, 10], [10, 11], [11, 12], // Middle
  [9, 13], [13, 14], [14, 15], [15, 16], // Ring
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20] // Pinky
];

const App: React.FC = () => {
  // -- Game State --
  const [status, setStatus] = useState<GameStatus>(GameStatus.LOADING_MODEL);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [detectedDirection, setDetectedDirection] = useState<Direction | null>(null);
  
  // Speed Control: 1 (Slow) to 20 (Fast)
  const [speedLevel, setSpeedLevel] = useState<number>(10);
  const speedRef = useRef<number>(TICK_RATE_MS);

  // -- Refs for Logic --
  const snakeRef = useRef<Point[]>([{ x: 10, y: 10 }]);
  const foodRef = useRef<Point>(getRandomPosition());
  const directionRef = useRef<Direction>(Direction.RIGHT);
  const nextDirectionRef = useRef<Direction>(Direction.RIGHT); 
  const lastTickRef = useRef<number>(0);
  const animationFrameRef = useRef<number>(0);
  
  // -- DOM Refs --
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);

  // -- Update Speed Ref when State Changes --
  useEffect(() => {
    // Map slider 1-20 to approx 450ms - 50ms
    // Level 1 = 450ms (Slow)
    // Level 10 = ~260ms (Medium)
    // Level 20 = 50ms (Fast)
    const ms = 470 - (speedLevel * 20);
    speedRef.current = ms;
  }, [speedLevel]);

  // -- Initialization --
  useEffect(() => {
    const init = async () => {
      try {
        await gestureService.initialize();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { 
            width: CAMERA_WIDTH, 
            height: CAMERA_HEIGHT,
            frameRate: { ideal: 30 }
          }
        });
        
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.addEventListener('loadeddata', () => {
             videoRef.current?.play();
             setStatus(GameStatus.IDLE);
          });
        }
      } catch (err) {
        console.error("Initialization failed", err);
      }
    };
    init();

    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, []);

  // -- Helpers for drawing skeleton --
  const drawSkeleton = (landmarks: any[]) => {
    const ctx = overlayCanvasRef.current?.getContext('2d');
    if (!ctx || !overlayCanvasRef.current) return;

    ctx.clearRect(0, 0, CAMERA_WIDTH, CAMERA_HEIGHT);
    
    // Config
    const w = CAMERA_WIDTH;
    const h = CAMERA_HEIGHT;

    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    
    // Draw Connections
    ctx.strokeStyle = '#00ff41'; // Matrix Green
    HAND_CONNECTIONS.forEach(([startIdx, endIdx]) => {
      const start = landmarks[startIdx];
      const end = landmarks[endIdx];
      ctx.beginPath();
      // Mirror X coord for drawing because video is mirrored via CSS
      ctx.moveTo((1 - start.x) * w, start.y * h);
      ctx.lineTo((1 - end.x) * w, end.y * h);
      ctx.stroke();
    });

    // Draw Points
    ctx.fillStyle = '#00ffff'; // Cyan nodes
    landmarks.forEach((point) => {
      ctx.beginPath();
      ctx.arc((1 - point.x) * w, point.y * h, 3, 0, 2 * Math.PI);
      ctx.fill();
    });
  };

  // -- Game Loop --
  const gameLoop = useCallback((timestamp: number) => {
    // 1. Process Gestures
    if (videoRef.current && status !== GameStatus.LOADING_MODEL) {
      const result = gestureService.detect(videoRef.current);
      
      // Draw Skeleton Overlay
      if (result.landmarks) {
        drawSkeleton(result.landmarks);
      } else if (overlayCanvasRef.current) {
        const ctx = overlayCanvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, CAMERA_WIDTH, CAMERA_HEIGHT);
      }

      // Always update detected direction for diagnostics, even if IDLE
      if (result.direction) {
        setDetectedDirection(result.direction);
        
        if (status === GameStatus.PLAYING) {
          const current = directionRef.current;
          const input = result.direction;
          
          let isValidTurn = true;
          if (current === Direction.UP && input === Direction.DOWN) isValidTurn = false;
          if (current === Direction.DOWN && input === Direction.UP) isValidTurn = false;
          if (current === Direction.LEFT && input === Direction.RIGHT) isValidTurn = false;
          if (current === Direction.RIGHT && input === Direction.LEFT) isValidTurn = false;

          if (isValidTurn) {
            nextDirectionRef.current = input;
          }
        }
      }
    }

    // 2. Game Logic
    if (status === GameStatus.PLAYING) {
      if (timestamp - lastTickRef.current > speedRef.current) {
        updateGame();
        lastTickRef.current = timestamp;
      }
    }

    // 3. Render Game Board
    drawGame();
    
    animationFrameRef.current = requestAnimationFrame(gameLoop);
  }, [status]); // speedRef is ref, so no dependency needed

  useEffect(() => {
    animationFrameRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(animationFrameRef.current);
  }, [gameLoop]);

  const updateGame = () => {
    directionRef.current = nextDirectionRef.current;
    const currentHead = snakeRef.current[0];
    const newHead = { ...currentHead };

    switch (directionRef.current) {
      case Direction.UP: newHead.y -= 1; break;
      case Direction.DOWN: newHead.y += 1; break;
      case Direction.LEFT: newHead.x -= 1; break;
      case Direction.RIGHT: newHead.x += 1; break;
    }

    if (
      newHead.x < 0 || newHead.x >= GRID_SIZE || 
      newHead.y < 0 || newHead.y >= GRID_SIZE ||
      snakeRef.current.some(segment => segment.x === newHead.x && segment.y === newHead.y)
    ) {
      gameOver();
      return;
    }

    snakeRef.current.unshift(newHead);

    if (newHead.x === foodRef.current.x && newHead.y === foodRef.current.y) {
      setScore(prev => prev + 10); // Standard arcade score
      generateFood();
    } else {
      snakeRef.current.pop();
    }
  };

  const generateFood = () => {
    let newPos;
    let isCollision;
    do {
      newPos = getRandomPosition();
      // eslint-disable-next-line no-loop-func
      isCollision = snakeRef.current.some(s => s.x === newPos.x && s.y === newPos.y);
    } while (isCollision);
    foodRef.current = newPos;
  };

  const gameOver = () => {
    setStatus(GameStatus.GAME_OVER);
    setHighScore(prev => Math.max(prev, score));
  };

  const resetGame = () => {
    snakeRef.current = [{ x: Math.floor(GRID_SIZE / 2), y: Math.floor(GRID_SIZE / 2) }];
    directionRef.current = Direction.RIGHT;
    nextDirectionRef.current = Direction.RIGHT;
    setScore(0);
    generateFood();
    setStatus(GameStatus.PLAYING);
  };

  const drawGame = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear
    ctx.fillStyle = '#050505'; // Dark BG
    ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

    // Grid Lines
    ctx.strokeStyle = '#0a2a0a';
    ctx.lineWidth = 1;
    for (let i = 0; i <= GRID_SIZE; i++) {
      ctx.beginPath();
      ctx.moveTo(i * CELL_SIZE, 0);
      ctx.lineTo(i * CELL_SIZE, BOARD_SIZE);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * CELL_SIZE);
      ctx.lineTo(BOARD_SIZE, i * CELL_SIZE);
      ctx.stroke();
    }

    // Food (Red in reference)
    const fx = foodRef.current.x * CELL_SIZE;
    const fy = foodRef.current.y * CELL_SIZE;
    ctx.fillStyle = '#ff003c'; 
    ctx.shadowBlur = 20;
    ctx.shadowColor = '#ff003c';
    ctx.fillRect(fx + 2, fy + 2, CELL_SIZE - 4, CELL_SIZE - 4);
    ctx.shadowBlur = 0;

    // Snake (Green in reference)
    snakeRef.current.forEach((segment, index) => {
      const x = segment.x * CELL_SIZE;
      const y = segment.y * CELL_SIZE;
      ctx.fillStyle = index === 0 ? '#00ff41' : '#00cc33';
      ctx.shadowBlur = index === 0 ? 15 : 0;
      ctx.shadowColor = '#00ff41';
      ctx.fillRect(x + 1, y + 1, CELL_SIZE - 2, CELL_SIZE - 2);
      ctx.shadowBlur = 0;
    });
  };

  return (
    <div className="min-h-screen bg-[#050505] p-6 flex flex-col font-mono text-[#00ff41] select-none overflow-hidden">
      
      {/* Header */}
      <header className="flex justify-between items-end mb-6 border-b border-[#003300] pb-4">
        <div>
          <h1 className="text-5xl font-bold tracking-tighter text-white">
            <span className="text-[#00ff41]">NEURO</span>SNAKE
          </h1>
          <div className="flex items-center gap-2 mt-2">
            <div className={`w-3 h-3 rounded-full ${status === GameStatus.LOADING_MODEL ? 'bg-yellow-500 animate-pulse' : 'bg-[#00ff41]'}`}></div>
            <span className="text-xs tracking-widest text-[#008f11]">SYSTEM ONLINE</span>
          </div>
        </div>
        
        <div className="text-right">
          <div className="text-xs text-[#008f11] mb-1">SCORE</div>
          <div className="text-6xl font-bold text-white leading-none font-[monospace]">
            {score.toString().padStart(3, '0')}
          </div>
        </div>
      </header>

      {/* Main Grid Layout */}
      <main className="flex flex-col md:flex-row gap-6 flex-1 h-full">
        
        {/* Left Sidebar: Vision & Status */}
        <aside className="w-full md:w-[340px] flex flex-col gap-6">
          
          {/* Visual Input Module */}
          <div className="border border-[#003300] p-1 bg-black relative shadow-[0_0_15px_rgba(0,255,65,0.05)]">
            {/* Corner Brackets */}
            <div className="absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 border-[#00ff41] z-20"></div>
            <div className="absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 border-[#00ff41] z-20"></div>
            <div className="absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 border-[#00ff41] z-20"></div>
            <div className="absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 border-[#00ff41] z-20"></div>
            
            {/* Label Tab */}
            <div className="absolute -top-3 left-4 bg-[#050505] px-2 text-xs text-[#008f11] font-bold z-20 border-x border-[#003300]">
              VISUAL INPUT
            </div>

            {/* Video & Overlay */}
            <div className="relative aspect-[4/3] bg-[#0a0a0a] overflow-hidden">
              <video 
                ref={videoRef} 
                className="w-full h-full object-cover opacity-40 grayscale mix-blend-screen"
                style={{ transform: 'scaleX(-1)' }}
                playsInline 
                muted
              />
              <canvas
                ref={overlayCanvasRef}
                width={CAMERA_WIDTH}
                height={CAMERA_HEIGHT}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
              {/* Scanlines Overlay */}
              <div className="absolute inset-0 scanlines pointer-events-none opacity-50"></div>
            </div>
          </div>

          {/* Diagnostics Module */}
          <div className="flex-1 border border-[#003300] rounded-lg p-4 bg-[#0a0a0a] relative flex flex-col gap-4">
             <div className="flex justify-between items-center border-b border-[#003300] pb-2">
               <span className="text-[#00ff41] font-bold tracking-wider">STATUS DIAGNOSTICS</span>
               <svg className="w-6 h-6 text-[#00ff41]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z" />
               </svg>
             </div>
             
             <div className="space-y-4">
               <div className="flex justify-between items-center">
                 <span className="text-gray-500 text-sm">Tracking Model:</span>
                 <span className={`${status === GameStatus.LOADING_MODEL ? 'text-yellow-500' : 'text-[#00ff41]'} font-bold`}>
                   {status === GameStatus.LOADING_MODEL ? 'INITIALIZING...' : 'ACTIVE'}
                 </span>
               </div>
               
               <div className="flex justify-between items-center">
                 <span className="text-gray-500 text-sm">Detected Input:</span>
                 <span className="bg-[#003300] text-white px-2 py-0.5 rounded text-sm font-bold min-w-[60px] text-center">
                   {detectedDirection || '--'}
                 </span>
               </div>
             </div>

             {/* System Configuration */}
             <div className="border-t border-[#003300] pt-4 mt-2">
                <div className="flex justify-between items-center mb-2">
                   <span className="text-[#00ff41] text-xs font-bold uppercase">Synapse Speed</span>
                   <span className="text-[#008f11] text-xs">{speedLevel < 5 ? 'SLOW' : speedLevel > 15 ? 'OVERCLOCK' : 'NORMAL'}</span>
                </div>
                <input 
                  type="range" 
                  min="1" 
                  max="20" 
                  value={speedLevel} 
                  onChange={(e) => setSpeedLevel(parseInt(e.target.value))}
                  className="w-full h-2 bg-[#003300] rounded-lg appearance-none cursor-pointer accent-[#00ff41]"
                />
             </div>

             <div className="mt-auto pt-4 text-xs text-gray-500 border-t border-[#003300]">
               <p className="mb-2"> Point with index finger to steer.</p>
               <p> System mirrors movement.</p>
             </div>
          </div>

        </aside>

        {/* Right Content: Game Board */}
        <div className="flex-1 relative border-[3px] border-[#003300] rounded-xl overflow-hidden shadow-[0_0_50px_rgba(0,255,65,0.05)] bg-[#050505] flex items-center justify-center">
          
          <canvas
            ref={canvasRef}
            width={BOARD_SIZE}
            height={BOARD_SIZE}
            className="w-full max-w-[600px] h-auto aspect-square image-pixelated"
          />

          {/* Game Over / Menu Overlay */}
          {status !== GameStatus.PLAYING && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50">
               <div className="text-center p-8 border border-[#00ff41] bg-black/90 max-w-sm w-full relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-full h-1 bg-[#00ff41] animate-pulse"></div>
                  
                  {status === GameStatus.LOADING_MODEL && (
                    <div className="space-y-4">
                       <div className="w-12 h-12 border-4 border-t-[#00ff41] border-gray-800 rounded-full animate-spin mx-auto"></div>
                       <p className="text-[#00ff41] animate-pulse">ESTABLISHING NEURAL LINK...</p>
                    </div>
                  )}

                  {status === GameStatus.IDLE && (
                    <div>
                      <h2 className="text-2xl font-bold text-white mb-2">READY TO SYNC</h2>
                      <p className="text-gray-500 text-sm mb-6">Gesture control module active.</p>
                      <button 
                        onClick={resetGame}
                        className="w-full py-3 bg-[#00ff41] text-black font-bold hover:bg-white transition-colors tracking-widest"
                      >
                        INITIATE
                      </button>
                    </div>
                  )}

                  {status === GameStatus.GAME_OVER && (
                    <div>
                      <h2 className="text-3xl font-bold text-red-500 mb-2">SIGNAL LOST</h2>
                      <p className="text-gray-400 text-sm mb-6">FINAL SCORE: {score}</p>
                      <button 
                        onClick={resetGame}
                        className="w-full py-3 border border-[#00ff41] text-[#00ff41] hover:bg-[#00ff41] hover:text-black transition-colors tracking-widest font-bold"
                      >
                        RE-CONNECT
                      </button>
                    </div>
                  )}
               </div>
            </div>
          )}
        </div>

      </main>
    </div>
  );
};

export default App;