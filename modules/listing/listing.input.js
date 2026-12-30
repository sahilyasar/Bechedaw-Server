import sharp from "sharp";
import { ObjectId } from "mongodb";

const limits = new Map([["title", 150], ["description", 5000], ["location", 200]]);
const conditions = ["new", "like-new", "used", "refurbished"];

async function photo(file) {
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

export async function listingInput(req, creating) {
  let entries;
  if (Buffer.isBuffer(req.body)) {
    try {
      const form = await new Response(req.body, {
        headers: { "content-type": req.get("content-type") },
      }).formData();
      entries = [...form];
    } catch {
      return { error: "Invalid multipart form" };
    }
  } else {
    entries = Object.entries(req.body ?? {});
  }

  const fields = {};
  const files = [];
  for (const [key, raw] of entries) {
    if (key === "images") {
      files.push(raw);
      continue;
    }
    const value = typeof raw === "string" ? raw.trim() : "";
    if (Object.hasOwn(fields, key)) return { error: "Duplicate listing field" };
    if (limits.has(key) && value && value.length <= limits.get(key)) fields[key] = value;
    else if (key === "categoryId" && ObjectId.isValid(value)) fields.categoryId = new ObjectId(value);
    else if (key === "condition" && conditions.includes(value)) fields.condition = value;
    else if (key === "price" && /^\d{1,12}(\.\d{1,2})?$/.test(typeof raw === "number" ? String(raw) : value)
      && Number(raw) > 0) fields.price = Number(raw);
    else return { error: "Invalid or unsupported field: " + key };
  }

  if (creating && Object.keys(fields).length !== 6) return { error: "Complete all listing fields" };
  if (files.length > 4 || (creating && !files.length)) return { error: "Include 1 to 4 photos" };
  if (files.length) {
    fields.photos = [];
    for (const file of files) {
      const data = await photo(file);
      if (!data) return { error: "Upload a valid JPEG, PNG or WebP up to 5 MiB and 25 megapixels" };
      fields.photos.push(data);
    }
  }
  return Object.keys(fields).length ? { fields } : { error: "No changes supplied" };
}
