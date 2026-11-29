'use client';

import { useState, useRef, useEffect } from 'react';
import { Trash2, Download, Palette } from 'lucide-react';
import { cn } from '@/lib/utils';

const COLORS = [
  { name: 'Red', value: '#EF4444' },
  { name: 'Orange', value: '#F97316' },
  { name: 'Yellow', value: '#EAB308' },
  { name: 'Green', value: '#22C55E' },
  // Canvas strokeStyle can't read CSS variables, so paints are plain hex.
  { name: 'Sky blue', value: '#4BA8C8' },
  { name: 'Blue', value: '#3B82F6' },
  { name: 'Purple', value: '#A855F7' },
  { name: 'Pink', value: '#EC4899' },
  { name: 'Black', value: '#1E3A4A' },
];

// The paper is white, so drawings look the same on screen and when saved.
const PAPER = '#FFFFFF';

const BRUSH_SIZES = [
  { name: 'S', value: 2 },
  { name: 'M', value: 5 },
  { name: 'L', value: 10 },
  { name: 'XL', value: 20 },
];

function incrementDrawingCount() {
  try {
    const raw = localStorage.getItem('kid_game_scores');
    const scores = raw ? JSON.parse(raw) : {};
    const drawing = scores.drawing || { drawingsCreated: 0 };
    drawing.drawingsCreated++;
    scores.drawing = drawing;
    localStorage.setItem('kid_game_scores', JSON.stringify(scores));
  } catch {}
}

export function DrawingPad() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [currentColor, setCurrentColor] = useState(COLORS[4].value); // Sky blue
  const [brushSize, setBrushSize] = useState(BRUSH_SIZES[1].value);
  const [showColorPicker, setShowColorPicker] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const updateCanvasSize = () => {
      const container = canvas.parentElement;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
      ctx.fillStyle = PAPER;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };

    updateCanvasSize();
    window.addEventListener('resize', updateCanvasSize);
    return () => window.removeEventListener('resize', updateCanvasSize);
  }, []);

  function startDrawing(e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) {
    setIsDrawing(true);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const point = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(point.x, point.y);
  }

  function draw(e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const point = getPoint(e);
    ctx.strokeStyle = currentColor;
    ctx.lineWidth = brushSize;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
  }

  function stopDrawing() {
    setIsDrawing(false);
  }

  function getPoint(e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if ('touches' in e) {
      const touch = e.touches[0];
      return { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
    }
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  function saveDrawing() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    incrementDrawingCount();
    const link = document.createElement('a');
    link.download = `drawing-${Date.now()}.png`;
    link.href = canvas.toDataURL();
    link.click();
  }

  // Token colours with fallbacks (light), so the toolbar reads well anywhere.
  const PANEL = {
    background: 'var(--portal-surface, var(--card))',
    border: '1px solid var(--portal-border, var(--border))',
  };
  const INK = 'var(--portal-text-heading, var(--foreground))';
  const MUTED = 'var(--portal-muted, var(--muted-foreground))';
  const TOOL = 'w-12 h-12 rounded-2xl p-0 flex items-center justify-center transition-colors border-2';

  return (
    <div className="p-4 pb-8">
      {/* Toolbar */}
      <div className="max-w-4xl mx-auto mb-4">
        <div className="rounded-3xl p-4" style={PANEL}>
          <div className="flex items-center justify-between flex-wrap gap-3">
            {/* Brush sizes */}
            <div className="flex items-center gap-2" role="group" aria-label="Brush size">
              <span className="text-base font-bold" style={{ fontFamily: 'var(--font-kid-body)', color: MUTED }}>Brush</span>
              {BRUSH_SIZES.map((size) => (
                <button
                  key={size.value}
                  onClick={() => setBrushSize(size.value)}
                  aria-pressed={brushSize === size.value}
                  className={cn(
                    TOOL,
                    'text-base font-bold',
                    'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-secondary)]',
                    brushSize === size.value
                      ? 'bg-[var(--portal-primary)] border-[var(--portal-primary)] text-white'
                      : 'bg-[var(--portal-surface,var(--card))] border-[var(--portal-border,var(--border))] text-[var(--portal-text-heading,var(--foreground))]'
                  )}
                >
                  {size.name}
                </button>
              ))}
            </div>

            {/* Actions */}
            <div className="flex gap-2">
              <button
                onClick={() => setShowColorPicker(!showColorPicker)}
                aria-expanded={showColorPicker}
                className={cn(TOOL, 'bg-[var(--portal-secondary)] border-[var(--portal-secondary)]')}
                aria-label="Pick a colour"
              >
                <Palette className="w-5 h-5 text-white" aria-hidden />
              </button>
              <button
                onClick={clearCanvas}
                className={cn(TOOL, 'bg-[var(--portal-surface,var(--card))] border-[var(--portal-border,var(--border))]')}
                style={{ color: INK }}
                aria-label="Start a clean page"
              >
                <Trash2 className="w-5 h-5" aria-hidden />
              </button>
              <button
                onClick={saveDrawing}
                className={cn(TOOL, 'bg-[var(--portal-primary)] border-[var(--portal-primary)] hover:bg-[var(--portal-primary-hover)]')}
                aria-label="Save my drawing"
              >
                <Download className="w-5 h-5 text-white" aria-hidden />
              </button>
            </div>
          </div>

          {/* Color palette */}
          {showColorPicker && (
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Colours">
              {COLORS.map((color) => (
                <button
                  key={color.value}
                  onClick={() => {
                    setCurrentColor(color.value);
                    setShowColorPicker(false);
                  }}
                  aria-pressed={currentColor === color.value}
                  className={cn(
                    'w-12 h-12 rounded-full p-0 border-2 border-[var(--portal-border,var(--border))]',
                    'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--portal-secondary)]',
                    currentColor === color.value && 'ring-4 ring-[var(--portal-primary)] ring-offset-2'
                  )}
                  style={{ backgroundColor: color.value }}
                  aria-label={color.name}
                />
              ))}
            </div>
          )}

          {/* Current color indicator */}
          <div className="mt-3 flex items-center gap-2">
            <div
              className="w-6 h-6 rounded-full"
              style={{ backgroundColor: currentColor, border: '2px solid var(--portal-border, var(--border))' }}
            />
            <span className="text-base" style={{ fontFamily: 'var(--font-kid-body)', color: MUTED }}>
              Your colour
            </span>
          </div>
        </div>
      </div>

      {/* Canvas */}
      <div className="max-w-4xl mx-auto">
        <div className="rounded-3xl overflow-hidden" style={{ height: '450px', background: PAPER, border: '1px solid var(--portal-border, var(--border))' }}>
          <canvas
            ref={canvasRef}
            onMouseDown={startDrawing}
            onMouseMove={draw}
            onMouseUp={stopDrawing}
            onMouseLeave={stopDrawing}
            onTouchStart={startDrawing}
            onTouchMove={draw}
            onTouchEnd={stopDrawing}
            className="w-full h-full cursor-crosshair touch-none"
          />
        </div>
      </div>
    </div>
  );
}
