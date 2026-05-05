import React, { useState, useEffect, useRef, useCallback } from 'react';

const CHAR_W = 80;
const CHAR_H = 130;
const GROUND_HEIGHT = 100;
const GAME_SPEED = 9;
const GRAVITY = 0.8;
const JUMP_VELOCITY = 17;
const INVINCIBILITY_FRAMES = 90; // About 1.5 seconds at 60fps

// 8-bit Music Data
const C4 = 261.63, D4 = 293.66, E4 = 329.63, F4 = 349.23, G4 = 392.00, A4 = 440.00, AS4 = 466.16, C5 = 523.25, D5 = 587.33;
const MELODY = [
  // La cucaracha
  [C4, 0.15], [C4, 0.15], [C4, 0.15], [F4, 0.4], [A4, 0.6], [0, 0.1],
  // La cucaracha
  [C4, 0.15], [C4, 0.15], [C4, 0.15], [F4, 0.4], [A4, 0.6], [0, 0.1],
  // Ya no puede caminar
  [F4, 0.2], [F4, 0.2], [E4, 0.2], [E4, 0.2], [D4, 0.2], [D4, 0.2], [C4, 0.8], [0, 0.2],
  // Porque no tiene
  [C4, 0.15], [C4, 0.15], [C4, 0.15], [E4, 0.4], [G4, 0.6], [0, 0.1],
  // Porque le falta
  [C4, 0.15], [C4, 0.15], [C4, 0.15], [E4, 0.4], [G4, 0.6], [0, 0.1],
  // Las patitas de atras
  [C5, 0.2], [D5, 0.2], [C5, 0.2], [AS4, 0.2], [A4, 0.2], [G4, 0.2], [F4, 0.8], [0, 0.5]
];

export default function App() {
  const [renderState, setRenderState] = useState({
    status: 'start', // 'start', 'playing', 'gameover', 'won'
    score: 0,
    lives: 3,
    y: 0,
    entities: [],
    invincible: false,
    bobbing: 0
  });

  const [message, setMessage] = useState('');
  const [onFire, setOnFire] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const gameRef = useRef({
    status: 'start',
    score: 0,
    lives: 3,
    y: 0,
    vy: 0,
    entities: [],
    invincibleTimer: 0,
    frames: 0
  });

  const requestRef = useRef();
  const messageTimeout = useRef(null);
  const fireTimeout = useRef(null);
  
  // Synth Music Refs
  const audioCtxRef = useRef(null);
  const isPlayingRef = useRef(false);
  const synthAnimRef = useRef(null);
  const isMutedRef = useRef(isMuted);

  // Keep mute ref updated for the audio loop
  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  // 8-Bit Synth Engine
  const startMusic = useCallback(() => {
    if (!audioCtxRef.current) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      audioCtxRef.current = new AudioContext();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') ctx.resume();
    
    if (isPlayingRef.current) return;
    isPlayingRef.current = true;
    
    let noteIndex = 0;
    let nextNoteTime = ctx.currentTime + 0.1;

    const schedule = () => {
      if (!isPlayingRef.current) return;
      
      while (nextNoteTime < ctx.currentTime + 0.1) {
        const [freq, dur] = MELODY[noteIndex];
        // Only play if there's a frequency and game is not muted
        if (freq > 0 && !isMutedRef.current) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square'; // 'square' wave gives it the 8-bit sound
          osc.frequency.value = freq;
          osc.connect(gain);
          gain.connect(ctx.destination);
          
          osc.start(nextNoteTime);
          gain.gain.setValueAtTime(0.05, nextNoteTime); // volume
          gain.gain.setTargetAtTime(0, nextNoteTime + dur - 0.02, 0.015); // fade out slightly
          osc.stop(nextNoteTime + dur);
        }
        nextNoteTime += dur + 0.05;
        noteIndex = (noteIndex + 1) % MELODY.length;
      }
      synthAnimRef.current = requestAnimationFrame(schedule);
    };
    schedule();
  }, []);

  const stopMusic = useCallback(() => {
    isPlayingRef.current = false;
    cancelAnimationFrame(synthAnimRef.current);
  }, []);

  // Helper to manage message display duration
  const triggerMessage = useCallback((text) => {
    setMessage(text);
    if (messageTimeout.current) clearTimeout(messageTimeout.current);
    messageTimeout.current = setTimeout(() => setMessage(''), 2500);
  }, []);

  // Helper to manage fire effect duration
  const triggerFireEffect = useCallback(() => {
    setOnFire(true);
    if (fireTimeout.current) clearTimeout(fireTimeout.current);
    fireTimeout.current = setTimeout(() => setOnFire(false), 2000);
  }, []);

  const startGame = useCallback((e) => {
    // Prevent the click from bubbling up and double-triggering
    if (e && e.stopPropagation) e.stopPropagation();

    gameRef.current = {
      status: 'playing',
      score: 0,
      lives: 3,
      y: 0,
      vy: 0,
      entities: [],
      invincibleTimer: 0,
      frames: 0
    };
    setMessage('');
    setOnFire(false);

    // Start the synth!
    startMusic();
  }, [startMusic]);

  const jump = useCallback((e) => {
    const state = gameRef.current;
    if (state.status === 'playing' && state.y === 0) {
      state.vy = JUMP_VELOCITY;
    } else if (state.status !== 'playing') {
      startGame(e);
    }
  }, [startGame]);

  // Main Physics Engine & Game Loop
  const gameLoop = useCallback(() => {
    const state = gameRef.current;

    if (state.status === 'playing') {
      state.frames++;

      // 1. Physics (Gravity & Jumping)
      state.y += state.vy;
      state.vy -= GRAVITY;
      if (state.y <= 0) {
        state.y = 0;
        state.vy = 0;
      }

      // 2. Timers
      if (state.invincibleTimer > 0) state.invincibleTimer--;

      // 3. Move Entities
      state.entities.forEach(e => e.x -= GAME_SPEED);
      state.entities = state.entities.filter(e => e.x > -100);

      // 4. Collision Detection
      // Slightly forgiving hitboxes
      const charBox = { 
        left: 110, 
        right: 110 + CHAR_W - 20, 
        bottom: state.y, 
        top: state.y + CHAR_H - 20 
      };

      for (let i = state.entities.length - 1; i >= 0; i--) {
        const e = state.entities[i];
        const eBox = { left: e.x + 10, right: e.x + e.w - 10, bottom: e.y, top: e.y + e.h };

        // Intersects?
        if (
          charBox.left < eBox.right &&
          charBox.right > eBox.left &&
          charBox.bottom < eBox.top &&
          charBox.top > eBox.bottom
        ) {
          if (e.type === 'police' && state.invincibleTimer === 0) {
            state.lives -= 1;
            state.invincibleTimer = INVINCIBILITY_FRAMES;
            if (state.lives <= 0) {
              state.status = 'gameover';
              stopMusic();
            }
          } else if (e.type === 'taco') {
            state.score += 1;
            triggerMessage("Happy Birthday to Me!");
            state.entities.splice(i, 1);
          } else if (e.type === 'spicy') {
            state.score += 5;
            triggerMessage("Mmmmm, Cinco de Taco Tuesday");
            triggerFireEffect();
            state.entities.splice(i, 1);
          }
        }
      }

      // 5. Check Win Condition
      if (state.score >= 100 && state.status !== 'won') {
        state.status = 'won';
        state.score = 100;
        stopMusic();
      }

      // 6. Spawning Logic
      const lastEntity = state.entities[state.entities.length - 1];
      const distToLast = lastEntity ? window.innerWidth - lastEntity.x : 9999;
      
      // Random gap between 300px and 600px
      const minDistance = 300 + Math.random() * 300; 

      if (distToLast > minDistance) {
        const rand = Math.random();
        // 35% chance police, 45% chance taco, 20% chance spicy taco
        if (rand < 0.35) {
          state.entities.push({ id: Date.now(), type: 'police', x: window.innerWidth, y: 0, w: 80, h: 50 });
        } else {
          const isSpicy = rand > 0.8;
          const heights = [0, 80, 160]; // Can spawn on ground, low air, high air
          const yPos = heights[Math.floor(Math.random() * heights.length)];
          state.entities.push({ 
            id: Date.now(), 
            type: isSpicy ? 'spicy' : 'taco', 
            x: window.innerWidth, 
            y: yPos, 
            w: 50, 
            h: 50 
          });
        }
      }
    }

    // Sync needed data to React state for Rendering
    setRenderState({
      status: state.status,
      score: state.score,
      lives: state.lives,
      y: state.y,
      entities: [...state.entities],
      invincible: state.invincibleTimer > 0,
      bobbing: (state.y === 0 && state.frames % 20 > 10) ? 5 : 0 // Simple running animation
    });

    requestRef.current = requestAnimationFrame(gameLoop);
  }, [triggerMessage, triggerFireEffect, stopMusic]);

  // Handle keyboard inputs
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        jump(e);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [jump]);

  // Start game loop
  useEffect(() => {
    requestRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(requestRef.current);
  }, [gameLoop]);

  return (
    <div 
      className="relative w-screen h-screen overflow-hidden bg-gradient-to-b from-sky-300 to-sky-100 select-none cursor-pointer touch-none"
      onClick={jump}
    >
      {/* HUD - Scoreboard & Lives */}
      <div className="absolute top-6 w-full flex justify-between px-8 z-50">
        <div className="bg-white/80 backdrop-blur px-6 py-3 rounded-2xl shadow-md border-2 border-sky-200">
          <div className="text-2xl font-bold flex gap-2">
            {[...Array(3)].map((_, i) => (
              <span key={i} className={`transform transition-all ${i < renderState.lives ? 'text-red-500 scale-100' : 'text-gray-300 scale-75'}`}>
                ❤️
              </span>
            ))}
          </div>
        </div>
        <div className="flex gap-4">
          <button 
            onClick={(e) => { e.stopPropagation(); setIsMuted(!isMuted); }}
            className="bg-white/80 backdrop-blur px-4 py-2 rounded-2xl shadow-md border-2 border-gray-200 text-2xl hover:bg-white transition-colors cursor-pointer"
            title={isMuted ? "Unmute Music" : "Mute Music"}
          >
            {isMuted ? '🔇' : '🎵'}
          </button>
          <div className="bg-white/80 backdrop-blur px-8 py-3 rounded-2xl shadow-md border-2 border-yellow-400">
            <h1 className="text-3xl font-black text-orange-600 tracking-wider m-0 leading-none">
              SCORE: <span className="text-blue-600">{renderState.score}</span><span className="text-gray-400 text-lg">/100</span>
            </h1>
          </div>
        </div>
      </div>

      {/* Sun/Clouds Decoration */}
      <div className="absolute top-10 right-20 text-8xl text-yellow-300 opacity-80 pointer-events-none">☀️</div>
      <div className="absolute top-24 left-1/4 text-7xl text-white opacity-60 pointer-events-none">☁️</div>
      <div className="absolute top-16 right-1/3 text-6xl text-white opacity-40 pointer-events-none">☁️</div>

      {/* Dynamic Entities (Tacos & Police) */}
      {renderState.entities.map(e => (
        <div 
          key={e.id}
          className="absolute text-5xl"
          style={{ 
            left: e.x, 
            bottom: e.y + GROUND_HEIGHT,
            width: e.w,
            height: e.h,
          }}
        >
          {e.type === 'police' && <span className="absolute bottom-0 text-[60px] transform -scale-x-100 drop-shadow-md">🚓</span>}
          {e.type === 'taco' && <span className="absolute bottom-0 text-[45px] drop-shadow-md animate-pulse">🌮</span>}
          {e.type === 'spicy' && (
            <div className="absolute bottom-0 text-[45px] animate-bounce drop-shadow-md">
              <span className="absolute -top-3 left-1/2 transform -translate-x-1/2 text-2xl">🌶️</span>
              🌮
            </div>
          )}
        </div>
      ))}

      {/* Main Character */}
      <div 
        className="absolute z-40 transition-transform duration-75 ease-out"
        style={{ 
          left: 100, // Fixed X position (side-scroller style)
          bottom: renderState.y + GROUND_HEIGHT + renderState.bobbing,
          width: CHAR_W,
          height: CHAR_H
        }}
      >
        <div className={`relative w-full h-full ${renderState.invincible ? 'opacity-50 animate-pulse' : ''}`}>
          
          {/* Speech Bubble */}
          {message && (
            <div className="absolute -top-20 left-1/2 transform -translate-x-1/2 w-max bg-white border-2 border-gray-200 rounded-2xl px-5 py-2 shadow-xl z-50">
              <p className="text-md font-bold text-gray-800">{message}</p>
              <div className="absolute -bottom-2 left-1/2 transform -translate-x-1/2 w-0 h-0 border-l-[8px] border-l-transparent border-t-[10px] border-t-white border-r-[8px] border-r-transparent drop-shadow-sm"></div>
            </div>
          )}

          {/* Fire Effect */}
          {onFire && (
            <div className="absolute -top-12 left-1/2 transform -translate-x-1/2 w-full flex justify-center z-50 pointer-events-none">
              <div className="text-5xl flex space-x-[-15px]">
                <span className="transform -rotate-12 scale-110 drop-shadow-[0_0_15px_rgba(255,100,0,0.8)]">🔥</span>
                <span className="transform -translate-y-4 scale-125 drop-shadow-[0_0_15px_rgba(255,100,0,0.8)] z-10">🔥</span>
                <span className="transform rotate-12 scale-110 drop-shadow-[0_0_15px_rgba(255,100,0,0.8)]">🔥</span>
              </div>
            </div>
          )}

          {/* Character Avatar */}
          <img 
            src={imageFailed ? "https://api.dicebear.com/7.x/avataaars/svg?seed=TacoLady&style=circle" : "Gemini_Generated_Image_5wlkn05wlkn05wlk.png"} 
            alt="Character" 
            onError={() => setImageFailed(true)}
            className={`w-[120px] absolute bottom-0 left-1/2 transform -translate-x-1/2 object-contain drop-shadow-2xl 
              ${onFire ? 'brightness-110 saturate-150 contrast-125 sepia-[.3]' : ''} 
              ${renderState.y > 0 ? '-rotate-6' : ''}`} // Tilt slightly when jumping
          />
        </div>
      </div>

      {/* Scrolling Ground Floor */}
      <div 
        className="absolute bottom-0 w-full bg-emerald-500 border-t-8 border-emerald-600"
        style={{ height: GROUND_HEIGHT }}
      >
        {/* Animated grass texture effect */}
        <div 
          className={`w-full h-full opacity-30 ${renderState.status === 'playing' ? 'animate-[slideLeft_2s_linear_infinite]' : ''}`}
          style={{
            backgroundImage: `repeating-linear-gradient(45deg, transparent, transparent 10px, rgba(0,100,0,0.2) 10px, rgba(0,100,0,0.2) 20px)`,
            backgroundSize: '28px 28px'
          }}
        />
      </div>

      {/* Overlay - Start / Game Over / Win */}
      {renderState.status !== 'playing' && (
        <div className="absolute inset-0 bg-black/40 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-white p-8 rounded-3xl shadow-2xl text-center max-w-md transform transition-all hover:scale-105 border-4 border-sky-400">
            {renderState.status === 'start' && (
              <>
                <h2 className="text-4xl font-black mb-4 text-sky-600">Taco Runner</h2>
                <p className="text-gray-600 mb-6 font-semibold">Jump over the Police Cars (🚓) and collect Tacos (🌮)! Get 100 points to win.</p>
                <button 
                  onClick={startGame}
                  className="bg-sky-500 hover:bg-sky-600 text-white font-bold py-3 px-8 rounded-full text-xl shadow-lg transition-colors cursor-pointer"
                >
                  Tap or Space to Start
                </button>
              </>
            )}
            {renderState.status === 'gameover' && (
              <>
                <h2 className="text-4xl font-black mb-2 text-red-600">BUSTED!</h2>
                <p className="text-2xl font-bold mb-6 text-gray-700">Final Score: {renderState.score}</p>
                <button 
                  onClick={startGame}
                  className="bg-red-500 hover:bg-red-600 text-white font-bold py-3 px-8 rounded-full text-xl shadow-lg transition-colors cursor-pointer"
                >
                  Tap or Space to Restart
                </button>
              </>
            )}
            {renderState.status === 'won' && (
              <>
                <h2 className="text-5xl font-black mb-2 text-green-500">YOU WIN! 🎉</h2>
                <p className="text-xl font-bold mb-6 text-gray-700">Happy Birthday! You got 100 points!</p>
                <button 
                  onClick={startGame}
                  className="bg-green-500 hover:bg-green-600 text-white font-bold py-3 px-8 rounded-full text-xl shadow-lg transition-colors cursor-pointer"
                >
                  Play Again
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Global CSS for Animations */}
      <style dangerouslySetInnerHTML={{__html: `
        @keyframes slideLeft {
          from { background-position: 0 0; }
          to { background-position: -28px 0; }
        }
      `}} />
    </div>
  );
}