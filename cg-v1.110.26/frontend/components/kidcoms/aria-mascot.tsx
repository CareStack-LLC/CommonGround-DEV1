'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ARIAMascotProps {
  greeting?: string;
  state?: 'idle' | 'greeting' | 'loading' | 'success';
  className?: string;
}

export function ARIAMascot({
  greeting,
  state = 'idle',
  className
}: ARIAMascotProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    // Entrance animation
    const timer = setTimeout(() => setIsVisible(true), 100);
    return () => clearTimeout(timer);
  }, []);

  // The greeting bubble fades in with the entrance. A greeting that arrives
  // later shows straight away, as it always did.
  const showGreeting = isVisible;

  return (
    <div
      className={cn(
        "relative flex flex-col items-center transition-all duration-500",
        isVisible ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-2",
        className
      )}
    >
      {/* Greeting bubble */}
      {greeting && (
        <div
          className={cn(
            "mb-4 px-6 py-3 bg-kid-card rounded-full border border-kid-line",
            "transition-opacity duration-300",
            showGreeting ? "opacity-100" : "opacity-0"
          )}
        >
          <p
            className="text-base md:text-lg font-bold text-kid-ink whitespace-nowrap"
            style={{ fontFamily: 'var(--portal-font-heading)' }}
          >
            {greeting}
          </p>
        </div>
      )}

      {/* ARIA mascot */}
      <div className="relative">
        <div
          className={cn(
            "relative z-10",
            state === 'idle' && "animate-aria-float",
            state === 'greeting' && "animate-aria-hop",
            state === 'loading' && "animate-aria-breathe",
            state === 'success' && "animate-aria-hop"
          )}
        >
          <Image
            src="/images/Aria.png"
            alt="ARIA"
            width={180}
            height={180}
            priority
          />
        </div>

        {/* Still decoration dots */}
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          <div className="absolute top-4 right-4 w-3 h-3 bg-kid-deco rounded-full" />
          <div className="absolute top-8 left-4 w-2 h-2 bg-kid-go rounded-full opacity-60" />
          <div className="absolute bottom-12 right-8 w-2 h-2 bg-kid-info rounded-full opacity-60" />
        </div>

        {/* Success stars (decoration only) */}
        {state === 'success' && (
          <div aria-hidden="true">
            <Star className="absolute -top-2 left-[calc(50%-14px)] w-7 h-7 text-kid-deco animate-aria-star" fill="currentColor" />
            <Star className="absolute top-1/4 -left-4 w-6 h-6 text-kid-deco animate-aria-star" fill="currentColor" style={{ animationDelay: '0.15s' }} />
            <Star className="absolute top-1/4 -right-4 w-6 h-6 text-kid-deco animate-aria-star" fill="currentColor" style={{ animationDelay: '0.3s' }} />
          </div>
        )}
      </div>

      {/* Flat ground shadow */}
      <div className="w-28 h-2 bg-kid-line rounded-full mt-2" aria-hidden="true" />

      <style>{`
        @keyframes aria-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-6px); }
        }

        @keyframes aria-hop {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-6px); }
        }

        @keyframes aria-breathe {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.85; }
        }

        @keyframes aria-star {
          0% { transform: scale(0.6); opacity: 0; }
          50% { transform: scale(1); opacity: 1; }
          100% { transform: scale(1); opacity: 0; }
        }

        .animate-aria-float { animation: aria-float 4s ease-in-out infinite; }
        .animate-aria-hop { animation: aria-hop 0.6s ease-in-out; }
        .animate-aria-breathe { animation: aria-breathe 2s ease-in-out infinite; }
        .animate-aria-star { animation: aria-star 1.2s ease-out forwards; }
      `}</style>
    </div>
  );
}
