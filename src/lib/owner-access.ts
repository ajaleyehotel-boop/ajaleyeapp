const ownerEmails = new Set(["emini_akin@yahoo.com", "ajaleyehotel@gmail.com"]);

export function isAuthorizedOwnerEmail(email: string | null | undefined) {
  return typeof email === "string" && ownerEmails.has(email.trim().toLowerCase());
}
