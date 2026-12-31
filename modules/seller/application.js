export function readApplication(body) {
  const { businessName, businessDescription } = body ?? {};
  if (typeof businessName !== "string" || !businessName.trim() || businessName.length > 120 ||
      typeof businessDescription !== "string" || !businessDescription.trim() || businessDescription.length > 2000 ||
      Object.keys(body).length !== 2) return null;
  return { businessName: businessName.trim(), businessDescription: businessDescription.trim() };
}
