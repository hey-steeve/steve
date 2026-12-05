export const fr = {
  "app.name": "Steve",
  "nav.home": "Accueil",
  "nav.agenda": "Agenda",
  "nav.steve": "Steve",
  "nav.challenges": "Défis",
  "nav.profile": "Profil",
  "demo.tag": "Démo",
  "locale.fr": "Français",
  "locale.en": "English",
  "locale.label": "Langue",
  "common.loading": "Chargement…",
  "common.retry": "Réessayer",
  "common.close": "Fermer",
  "common.back": "Retour",
  "common.error": "Une erreur est survenue.",
  "common.empty": "Rien pour le moment.",
} as const satisfies Record<string, string>;

export type CatalogKey = keyof typeof fr;
