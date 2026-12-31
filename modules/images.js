import sharp from "sharp";

export async function photo(file) {
  if (!(file instanceof File) || !file.size || file.size > 5 * 1024 * 1024) return null;
  try {
    const input = sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 25000000 });
    const { format } = await input.metadata();
    if (!["jpeg", "png", "webp"].includes(format)) return null;
    const data = await input.rotate().resize(1600, 1600, {
      fit: "inside", withoutEnlargement: true,
    }).webp({ quality: 82 }).toBuffer();
    return data.length <= 3 * 1024 * 1024 ? data : null;
  } catch {
    return null;
  }
}

export async function uploadImage(data) {
  const key = process.env.IMGBB_API_KEY;
  if (!key) throw new Error("ImgBB is not configured");
  const body = new FormData();
  body.set("image", new Blob([data], { type: "image/webp" }), "photo.webp");
  const response = await fetch("https://api.imgbb.com/1/upload?key=" + encodeURIComponent(key), {
    method: "POST", body, signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error("ImgBB upload failed");
  const result = await response.json();
  const url = result.data?.url;
  if (!result.success || !url?.startsWith("https://i.ibb.co/")) throw new Error("Invalid ImgBB response");
  return url;
}

export async function uploadSingle(req, res) {
  if (!Buffer.isBuffer(req.body)) return res.status(400).json({ message: "Select an image." });
  const file = new File([req.body], "image", { type: req.get("content-type") });
  const data = await photo(file);
  if (!data) return res.status(400).json({ message: "Choose a JPEG, PNG or WebP up to 5 MB and 25 megapixels." });
  try {
    const url = await req.app.locals.uploadImage(data);
    res.status(201).json({ url });
  } catch {
    res.status(502).json({ message: "Image upload failed. Please try again." });
  }
}
