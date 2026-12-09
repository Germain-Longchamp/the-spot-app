import { expect, type Page } from "@playwright/test";

/**
 * The guest's only way to a photo is the camera (SCRUM-73). In tests, the
 * camera films a still picture: getUserMedia returns a canvas stream of the
 * given image, and the app's real capture code takes the photo from it (the
 * middle 4:5 of the picture, as on a phone).
 */
export async function fakeCamera(page: Page, image: Buffer) {
  const src = `data:image/png;base64,${image.toString("base64")}`;
  await page.evaluate(async (dataUrl) => {
    const picture = new Image();
    picture.src = dataUrl;
    await picture.decode();
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = picture.naturalWidth;
      canvas.height = picture.naturalHeight;
      const context = canvas.getContext("2d")!;
      const draw = () => context.drawImage(picture, 0, 0);
      draw();
      // A canvas stream sends frames only when the canvas is drawn on.
      setInterval(draw, 50);
      return canvas.captureStream(20);
    };
    navigator.mediaDevices.enumerateDevices = async () => [];
  }, src);
}

/** From the event's home: "Prendre une photo", then the shutter, as a guest. */
export async function takePhoto(page: Page, image: Buffer) {
  const open = page.getByRole("button", { name: "Prendre une photo" });
  await open.waitFor();
  await fakeCamera(page, image);
  await open.click();
  const shutter = page.getByRole("button", { name: "Prendre la photo" });
  await expect(shutter).toBeEnabled();
  await expect
    .poll(() => page.getByLabel("Aperçu de la caméra").evaluate((v: HTMLVideoElement) => v.videoWidth))
    .toBeGreaterThan(0);
  await shutter.click();
}
