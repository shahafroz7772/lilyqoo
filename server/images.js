import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

// Re-encode every upload: this drops EXIF (including GPS location) and anything that isn't a real image.
export async function processImage(buffer) {
  const base = sharp(buffer, { failOn: 'error', limitInputPixels: 50e6 }).rotate(); // apply EXIF orientation first
  const meta = await base.metadata();
  if (!meta.width || !meta.height) throw new Error('not an image');
  const { data: full, info } = await base.clone()
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer({ resolveWithObject: true });
  const thumb = await base.clone()
    .resize({ width: 400, height: 300, fit: 'cover', position: 'attention' })
    .webp({ quality: 72 })
    .toBuffer();
  return { full, thumb, width: info.width, height: info.height };
}
