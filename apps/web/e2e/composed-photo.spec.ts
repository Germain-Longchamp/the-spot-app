import { test, expect, Page } from "@playwright/test";
import { mockAlbum } from "./support/album-mocks";
import { takePhoto } from "./support/camera";
import { json, mockGuestBackend, mockPhotoBackend } from "./support/guest-mocks";
import { mockGallery } from "./support/gallery-mocks";
import { stripes } from "./support/images";

// SCRUM-79 — The guests see each photo as it is printed: frame and texts.

test.use({ viewport: { width: 390, height: 844 } });

async function openGallery(page: Page, photos: string[], withPage: string[]) {
  await mockAlbum(page, { photos: [] });
  await mockGuestBackend(page, { event: { gallery_enabled: true, gallery_visible: true } });
  await page.route("**/rest/v1/photos?**", (route) => json(route, []));
  const gallery = await mockGallery(page, photos, { withPage });
  await page.goto("/e/jeton-de-test/galerie");
  await expect(page.getByTestId("gallery-photo")).toHaveCount(photos.length);
  return gallery;
}

/**
 * Scenario: Galerie
 *   Given une photo partagée dans la galerie
 *   Then la grille et la visionneuse montrent l'image complète, cadre et texte compris
 */
test("galerie : la grille et la visionneuse montrent la page entière", async ({ page }) => {
  const gallery = await openGallery(page, ["p2", "p1"], ["p2"]);

  const tile = page.getByTestId("gallery-photo").first().getByRole("img");
  await expect(tile).toHaveAttribute("src", /p2-print-thumb\.jpg/);
  // A standing 10 × 15 page: the tile has its proportions, nothing cut.
  const box = (await tile.boundingBox())!;
  expect(box.height / box.width).toBeCloseTo(1.5, 1);
  // A photo sent before this version: the photo itself, as before.
  await expect(page.getByTestId("gallery-photo").nth(1).getByRole("img")).toHaveAttribute(
    "src",
    /p1-thumb\.jpg/
  );

  await page.getByTestId("gallery-photo").first().click();
  const viewer = page.getByRole("dialog", { name: "Photo agrandie" });
  await expect(viewer.getByRole("img")).toHaveAttribute("src", /p2-print\.jpg/);
  expect(gallery.signed).not.toContain(expect.stringMatching(/p2\.jpg$/));

});

/**
 * Scenario: Photo gardée pour plus tard
 *   Given un invité qui écrit « Tonton Michel » et touche « Plus tard »
 *   Then la photo est enregistrée avec son texte
 */
test("« Plus tard » : le texte écrit part avec la photo", async ({ page }) => {
  await mockGuestBackend(page, { event: { gallery_enabled: true, gallery_visible: true } });
  const calls = await mockPhotoBackend(page);
  await page.goto("/e/jeton-de-test");
  await takePhoto(page, await stripes(800, 1000, [[200, 120, 90], [40, 90, 160]]));

  await page.getByRole("button", { name: "Modifier le texte du tirage" }).click();
  await page.getByLabel("Votre petit mot").fill("Tonton Michel");
  await page.getByLabel("Deuxième ligne (facultative)").fill("14 juin");
  await page.getByRole("button", { name: "C'est bon" }).click();
  await page.getByRole("button", { name: "Garder pour plus tard" }).click();

  await expect(page.getByRole("heading", { name: "Photo enregistrée" })).toBeVisible();
  expect(calls.registers).toHaveLength(1);
  expect(calls.registers[0]).toMatchObject({ p_frame_line1: "Tonton Michel", p_frame_line2: "14 juin" });
  expect(calls.prints).toHaveLength(0);
});
