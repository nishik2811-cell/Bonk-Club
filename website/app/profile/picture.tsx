"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { openBox } from "../box";
import { removePicture, savePicture } from "../friend-actions";
import { Face } from "../stories";

const SIDE = 320, CLOSEST = 4; // SIDE is the same as in lib/picture.ts, which turns anything else away
type Photo = { image: HTMLCanvasElement; x: number; y: number; zoom: number }; // x and y: the photo's middle, away from the square's

// What's drawn here is exactly what gets saved. Drawing it again also leaves behind what a photo carries along, like where it was taken.
function Crop({ photo, busy, done, cancel }: { photo: Photo; busy: boolean; done: (small: Blob | null) => void; cancel: () => void }) {
  const [at, set] = useState(photo), canvas = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDialogElement>(null), fingers = useRef(new Map<number, { x: number; y: number }>());
  const move = (by: Partial<Record<"x" | "y", number>>, times = 1, zoom?: number) => set((p) => {
    const z = Math.max(1, Math.min(CLOSEST, zoom ?? p.zoom * times)), fit = SIDE / Math.min(p.image.width, p.image.height), grown = z / p.zoom; // zooming keeps the middle in place
    const keep = (v: number, long: number) => { const most = (long * fit * z - SIDE) / 2; return Math.max(-most, Math.min(most, v)); }; // no empty edges
    return { ...p, zoom: z, x: keep(p.x * grown + (by.x ?? 0), p.image.width), y: keep(p.y * grown + (by.y ?? 0), p.image.height) };
  });
  useEffect(() => { openBox(box.current); }, []);
  useEffect(() => {
    const draw = canvas.current!.getContext("2d")!, { image, x, y, zoom } = at, scale = (SIDE / Math.min(image.width, image.height)) * zoom, w = image.width * scale, h = image.height * scale;
    draw.fillStyle = "#fff"; draw.fillRect(0, 0, SIDE, SIDE); draw.imageSmoothingQuality = "high";
    draw.drawImage(image, (SIDE - w) / 2 + x, (SIDE - h) / 2 + y, w, h);
  }, [at]);
  // One finger or the mouse moves it, and two fingers also zoom. The photo follows the point between them.
  const drag = (id: number, x: number, y: number, real: number) => {
    const all = fingers.current, was = all.get(id); if (!was) return;
    const other = [...all].find(([k]) => k !== id)?.[1], far = (p: { x: number; y: number }) => Math.hypot(p.x - other!.x, p.y - other!.y), by = real / all.size;
    all.set(id, { x, y }); move({ x: (x - was.x) * by, y: (y - was.y) * by }, other ? far({ x, y }) / Math.max(1, far(was)) : 1);
  };
  const arrows: Record<string, { x?: number; y?: number }> = { ArrowLeft: { x: -8 }, ArrowRight: { x: 8 }, ArrowUp: { y: -8 }, ArrowDown: { y: 8 } };
  return (
    <dialog ref={box} className="crop" aria-labelledby="crop-title" onCancel={(e) => { e.preventDefault(); if (!busy) cancel(); }}>
      <h2 id="crop-title">Move it into place</h2>
      <canvas ref={canvas} width={SIDE} height={SIDE} tabIndex={0} role="img" aria-label="Your picture. Drag it, pinch it, or use the arrow keys."
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
        onPointerMove={(e) => drag(e.pointerId, e.clientX, e.clientY, SIDE / e.currentTarget.clientWidth)} onPointerUp={(e) => fingers.current.delete(e.pointerId)} onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
        onKeyDown={(e) => { if (arrows[e.key]) { e.preventDefault(); move(arrows[e.key]); } }} />
      <div className="zoom"><button type="button" className="small" aria-label="Zoom out" disabled={at.zoom <= 1} onClick={() => move({}, 1 / 1.25)}>−</button><input type="range" aria-label="Zoom" min={1} max={CLOSEST} step={0.01} value={at.zoom} onChange={(e) => move({}, 1, Number(e.target.value))} /><button type="button" className="small" aria-label="Zoom in" disabled={at.zoom >= CLOSEST} onClick={() => move({}, 1.25)}>+</button></div>
      <div className="buttons"><button type="button" disabled={busy} onClick={() => canvas.current!.toBlob(done, "image/jpeg", 0.85)}>{busy ? "Saving…" : "Save"}</button><button type="button" className="plain" disabled={busy} onClick={cancel}>Cancel</button></div>
    </dialog>
  );
}
export function Picture({ name, picture, save: send = savePicture, remove = removePicture, note = "Anyone here can see it." }: { name: string; picture: string | null; save?: (f: FormData) => Promise<string | undefined>; remove?: () => Promise<unknown>; note?: string }) {
  const [problem, say] = useState<string>(), [photo, setPhoto] = useState<Photo | null>(null), [busy, go] = useTransition();
  const choose = async (file?: File) => {
    if (!file) return;
    say(undefined);
    const whole = await createImageBitmap(file).catch(() => null);
    if (whole) { // a phone's photo is huge, and drawing all of it at every move stops the slider from following
      const image = document.createElement("canvas"), k = Math.min(1, (SIDE * CLOSEST) / Math.min(whole.width, whole.height)); image.width = Math.round(whole.width * k); image.height = Math.round(whole.height * k);
      image.getContext("2d")!.drawImage(whole, 0, 0, image.width, image.height); whole.close(); setPhoto({ image, x: 0, y: 0, zoom: 1 });
    } else say("That file won't open as a picture. Try a JPG or PNG.");
  };
  const save = (small: Blob | null) => go(async () => {
    const f = new FormData();
    if (small) f.set("picture", small);
    say(await send(f).catch(() => "That didn't go through. Try again."));
    setPhoto(null);
  });
  return (
    <div className="picture">
      <label><Face name={name} picture={picture} /><span>{busy ? "Saving…" : picture ? "Change picture" : "Add a picture"}</span>
        <input className="sr" type="file" accept="image/*" disabled={busy} onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} /></label>
      {picture && !busy && <button type="button" className="plain" onClick={() => go(async () => { say(await remove().then(() => undefined, () => "That didn't go through. Try again.")); })}>Remove</button>}
      <small role="status">{problem ?? (picture ? "" : note)}</small>
      {photo && createPortal(<Crop photo={photo} busy={busy} done={save} cancel={() => setPhoto(null)} />, document.body)}
    </div>
  );
}
