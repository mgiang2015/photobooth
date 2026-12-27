import { useEffect, useRef, useState } from 'react';
import { paintVideo } from './videoCanvas';

export const isVideo = (b: Blob) => b.type.startsWith('video/');
/** Pictures that may move, and so must not be redrawn as a still. */
export const mayMove = (b: Blob) => isVideo(b) || b.type === 'image/gif' || b.type === 'image/webp';

/** Plays an admin's clip from its start, silently and over and over, looking like a moving picture. */
export function Motion({ blob }: { blob: Blob }) {
  const video = useRef<HTMLVideoElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(blob); // a new address each time, or a GIF would continue halfway
    setUrl(u);
    const v = video.current;
    if (!v) return () => URL.revokeObjectURL(u);
    v.muted = true;
    v.setAttribute('muted', ''); // React sets only the property
    v.src = u;
    const play = () => { void v.play().catch(() => {}); };
    v.addEventListener('pause', play);
    play();
    const stop = paintVideo(v, screen.current!);
    return () => { stop(); v.removeEventListener('pause', play); v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); };
  }, [blob]);
  if (!isVideo(blob)) return url ? <img className="motion" src={url} alt="" draggable={false} /> : null;
  return (
    <>
      <canvas className="motion" ref={screen} />
      <video className="unseen" ref={video} muted playsInline loop disablePictureInPicture aria-hidden tabIndex={-1} />
    </>
  );
}
