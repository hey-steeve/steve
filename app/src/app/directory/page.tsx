import { redirect } from "next/navigation";

export default async function DirectoryPage({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const key of ["specialty", "postalCode", "practitioner", "maxDistanceKm", "conventionnement"]) {
    const value = params?.[key];
    if (typeof value === "string") query.set(key, value);
  }
  redirect(query.size ? `/booking?${query}` : "/booking");
}
