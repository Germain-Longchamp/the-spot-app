/** Dates in the admin, in French, the same on the server and in the browser. */

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const dateTimeFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Paris",
});

/** "15 janvier 2027", from "2027-01-15". */
export const formatDate = (date: string) => dateFormat.format(new Date(`${date.slice(0, 10)}T00:00:00Z`));

/** "15 janv. 2027, 14:02", Paris time: the salons are in France. */
export const formatDateTime = (moment: string) => dateTimeFormat.format(new Date(moment));
