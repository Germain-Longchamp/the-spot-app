import { redirect } from "next/navigation";
import { DEFAULT_TAB } from "@/components/admin/nav";

export default function EventPage({ params }: { params: { id: string } }) {
  redirect(`/admin/evenements/${encodeURIComponent(params.id)}/${DEFAULT_TAB}`);
}
