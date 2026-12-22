const LONGEST = 1920; // pixels along the longer side of what is sent
const FROM_VIDEO = 16; // pictures taken across a video

/** The picture as a JPEG, made smaller if it is very large. */
export async function toPhoto(
  picture: CanvasImageSource,
  width: number,
  height: number,
): Promise<Blob> {
  const scale = Math.min(1, LONGEST / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const photo = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.92));
  if (!photo) throw new Error("A picture couldn't be read. Try again.");
  return photo;
}

/** Photos to learn a face from: the images chosen, and pictures from all along any videos. */
export async function photosFrom(files: File[], signal: AbortSignal): Promise<Blob[]> {
  const photos: Blob[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    if (file.type.startsWith("video/")) {
      photos.push(...(await fromVideo(file, signal)));
      continue;
    }
    const image = await createImageBitmap(file).catch(() => {
      throw new Error(`${file.name} can't be opened as a photo.`);
    });
    photos.push(await toPhoto(image, image.width, image.height));
    image.close();
  }
  return photos;
}

async function fromVideo(file: File, signal: AbortSignal): Promise<Blob[]> {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  const happens = (event: string) =>
    new Promise<void>((resolve, reject) => {
      video.addEventListener(event, () => resolve(), { once: true });
      video.addEventListener("error", () => reject(new Error(`${file.name} can't be played.`)), {
        once: true,
      });
    });
  try {
    video.muted = true;
    const ready = happens("loadeddata");
    video.src = url;
    await ready;
    if (!Number.isFinite(video.duration))
      throw new Error(`${file.name} doesn't say how long it is. Choose photos instead.`);
    const photos: Blob[] = [];
    for (let i = 0; i < FROM_VIDEO; i++) {
      signal.throwIfAborted();
      const arrived = happens("seeked");
      video.currentTime = ((i + 0.5) / FROM_VIDEO) * video.duration;
      await arrived;
      photos.push(await toPhoto(video, video.videoWidth, video.videoHeight));
    }
    return photos;
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
