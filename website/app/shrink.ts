const LONGEST = 2000, MOST = 900_000; // the server turns away anything much bigger

// Drawn again smaller, which also leaves behind what a photo carries along, like where it was taken.
export async function shrink(file: File) {
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  const canvas = document.createElement("canvas"), draw = canvas.getContext("2d")!;
  for (let long = LONGEST, quality = 0.88; long > 700; long *= 0.85, quality = Math.max(0.7, quality - 0.06)) {
    const k = Math.min(1, long / Math.max(image.width, image.height));
    canvas.width = Math.round(image.width * k); canvas.height = Math.round(image.height * k);
    draw.fillStyle = "#fff"; draw.fillRect(0, 0, canvas.width, canvas.height); draw.imageSmoothingQuality = "high"; draw.drawImage(image, 0, 0, canvas.width, canvas.height);
    const small = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (small && small.size <= MOST) return small;
  }
  return null;
}
