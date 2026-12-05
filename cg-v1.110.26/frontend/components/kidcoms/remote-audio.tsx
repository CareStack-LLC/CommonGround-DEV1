'use client';

import { useEffect, useRef } from 'react';

interface AudioParticipant {
  odId: string;
  isLocal: boolean;
  audioTrack: MediaStreamTrack | null;
}

/**
 * Plays each remote participant's microphone exactly once per call page.
 *
 * Call pages mount the same remote video tile in a phone layout and a desktop
 * layout (one hidden with CSS), and Theater Mode adds its own small tiles on
 * top. When every tile played audio, the other person's voice came out two to
 * four times at once, which sounds like an echo. Tiles now show video only and
 * this component, rendered once per page, owns the audio.
 */
export function RemoteAudio({ participants }: { participants: Iterable<AudioParticipant> }) {
  const remote = Array.from(participants).filter((p) => !p.isLocal && p.audioTrack);
  return (
    <>
      {remote.map((p) => (
        <RemoteAudioTrack key={p.odId} track={p.audioTrack as MediaStreamTrack} />
      ))}
    </>
  );
}

function RemoteAudioTrack({ track }: { track: MediaStreamTrack }) {
  const ref = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    audio.srcObject = new MediaStream([track]);
    audio.play().catch(() => {
      // Autoplay can be blocked until the user interacts with the page; the
      // join button counts as interaction, so a retry on the next gesture
      // covers the rare case where it does not.
      const retry = () => {
        audio.play().catch(() => {});
        window.removeEventListener('pointerdown', retry);
      };
      window.addEventListener('pointerdown', retry, { once: true });
    });
    return () => {
      audio.pause();
      audio.srcObject = null;
    };
  }, [track]);

  return <audio ref={ref} autoPlay className="hidden" aria-hidden="true" />;
}
