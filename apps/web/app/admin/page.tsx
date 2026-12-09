import { redirect } from "next/navigation";

/** The admin opens on its list of events (SCRUM-74). */
export default function AdminPage() {
  redirect("/admin/evenements");
}
