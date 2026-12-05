'use client';

import { useEffect, useRef } from 'react';
import { MicOff } from 'lucide-react';

export interface BubbleParticipant {
  odId: string;
  odName: string;
  isLocal: boolean;
  videoTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
  videoOn: boolean;
  audioOn: boolean;
}

/**
 * The call's faces, kept on screen while watching, reading, drawing or
 * playing together. Phones show the other person top-right; tablets and up
 * show both people in a column (callers reserve md:pr-48 for it, and on phones max-md:portrait:pt-36 / max-md:landscape:pr-28 where the bubble would cover something you touch). Video only:
 * sound comes from the call page's single <RemoteAudio>.
 */
export function CallBubbles({ participants }: { participants: Map<string, BubbleParticipant> | Iterable<BubbleParticipant> }) {
  const list = Array.from(participants instanceof Map ? participants.values() : participants);
  const local = list.find((p) => p.isLocal);
  const remote = list.filter((p) => !p.isLocal);
  return (
    <>
      <div className="md:hidden absolute top-2 right-2 z-10">
        {remote.slice(0, 1).map((participant) => (
          <div
            key={participant.odId}
            className="w-24 h-32 rounded-xl overflow-hidden border-2 border-cg-sage/50 bg-foreground surface-dark"
          >
            <PiPVideoTile participant={participant} />
          </div>
        ))}
      </div>
      <div className="hidden md:flex absolute top-4 right-4 z-10 flex-col space-y-2">
        {remote.slice(0, 1).map((participant) => (
          <div
            key={participant.odId}
            className="w-40 h-28 rounded-xl overflow-hidden border-2 border-cg-sage/50 bg-foreground surface-dark"
          >
            <PiPVideoTile participant={participant} />
          </div>
        ))}
        {local && (
          <div className="w-40 h-28 rounded-xl overflow-hidden border-2 border-cg-slate/50 bg-foreground surface-dark">
            <PiPVideoTile participant={local} />
          </div>
        )}
      </div>
    </>
  );
}

// Small PiP video tile component (video only)
function PiPVideoTile({ participant }: { participant: BubbleParticipant }) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (participant.videoTrack) {
      const stream = new MediaStream([participant.videoTrack]);
      video.srcObject = stream;
      video.play().catch(console.error);
    } else {
      video.srcObject = null;
    }
  // The <video> mounts only once the track is playable (videoOn), often after
  // the track itself arrived: re-attach then too, or the tile stays black.
  }, [participant.videoTrack, participant.videoOn]);

  // Sound comes from the call page's single <RemoteAudio>; a tile only shows video.

  return (
    <div className="relative h-full w-full">
      {participant.videoOn && participant.videoTrack ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={participant.isLocal}
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center" style={{ background: 'var(--portal-primary, #1C735B)' }}>
          <div
            className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center text-white text-lg font-bold"
            style={{ fontFamily: 'var(--font-kid-heading)' }}
          >
            {participant.odName[0]?.toUpperCase() || '?'}
          </div>
        </div>
      )}

      {/* Name label */}
      <div className="absolute bottom-0 left-0 right-0 bg-cg-ink/80 px-2 py-1">
        <span className="text-white text-xs truncate block" style={{ fontFamily: 'var(--font-kid-body)' }}>
          {participant.odName}
          {participant.isLocal && <span className="text-cg-amber"> (You)</span>}
        </span>
      </div>

      {/* Mute indicator */}
      {!participant.audioOn && (
        <div className="absolute top-1 right-1 p-1 bg-destructive rounded-full">
          <MicOff className="h-2.5 w-2.5 text-white" />
        </div>
      )}
    </div>
  );
}
