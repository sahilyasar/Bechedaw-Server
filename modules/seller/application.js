const formats = [
  ["image/jpeg", "ffd8ff"],
  ["image/png", "89504e470d0a1a0a"],
  ["application/pdf", "255044462d"],
];

export async function readApplication(req) {
  if (!Buffer.isBuffer(req.body)) return null;
  let form;
  try {
    form = await new Response(req.body, {
      headers: { "content-type": req.get("content-type") },
    }).formData();
  } catch {
    return null;
  }
  const name = form.get("businessName");
  const description = form.get("businessDescription");
  const file = form.get("nidOrDocument");
  if (typeof name !== "string" || !name.trim() || name.length > 120 ||
      typeof description !== "string" || !description.trim() || description.length > 2000 ||
      !(file instanceof File) || file.size > 5 * 1024 * 1024) return null;

  const data = Buffer.from(await file.arrayBuffer());
  const valid = formats.some(([type, signature]) =>
    file.type === type && data.toString("hex", 0, signature.length / 2) === signature);
  if (!valid) return null;
  return {
    businessName: name.trim(),
    businessDescription: description.trim(),
    nidOrDocument: { type: file.type, data },
  };
}
