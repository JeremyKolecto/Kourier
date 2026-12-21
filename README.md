# Kourier

Page locale pour livrer le service purchase : on coche les commits de `main` à livrer, Kourier crée la branche
`release/purchase/X.Y.Z` par cherry-pick, puis la déploie en staging et en prod avec le workflow `Deploy ECS Service`.
Chaque développeur le lance sur sa machine, avec son propre compte GitHub.

![Kourier : la release en attente, staging et prod, les commits à livrer et les derniers déploiements](docs/screenshots/kourier.png)

Règles pour les agents dans `AGENTS.md`.

## Prérequis

- Node ≥ 22 et pnpm 10.
- `gh auth login` avec un compte qui peut pousser sur kolecto et lancer ses workflows, puis une fois
  `gh auth refresh -s workflow`. Sans ce droit, GitHub refuse le push d'une release dont un cherry-pick touche
  `.github/workflows`.
- Un clone de kolecto dont le remote `origin` est `kolecto/kolecto`. Par défaut, Kourier le cherche dans
  `~/Developer/kolecto`.
- Pour la mise à jour de Jira (facultatif) : un jeton API Jira, créé sur
  https://id.atlassian.com/manage-profile/security/api-tokens, dans `JIRA_EMAIL` et `JIRA_API_TOKEN`. Sans eux,
  Kourier ne touche pas à Jira.

Pas besoin de clé SSH : git passe en HTTPS avec le token de `gh`. Kourier utilise toujours le compte de
`gh auth login` et ignore `GITHUB_TOKEN` / `GH_TOKEN`, que le `.npmrc` de kolecto lit pour les paquets npm.

## Lancer

```bash
pnpm install
pnpm start     # construit la page puis sert la page et l'API
```

Ouvrir http://127.0.0.1:4321.

| Variable | Défaut | Rôle |
|---|---|---|
| `KOLECTO_DIR` | `~/Developer/kolecto` | Le clone kolecto dans lequel Kourier lance git et gh |
| `PORT` | `4321` | Le port de Kourier |
| `JIRA_EMAIL` | aucun | L'e-mail de votre compte Jira (kolecto-ca.atlassian.net) |
| `JIRA_API_TOKEN` | aucun | Votre jeton API Jira |

Exemple : `KOLECTO_DIR=~/code/kolecto pnpm start`.

## Le parcours d'une release

1. **À livrer** liste les commits purchase de `main` absents de la prod. On coche ceux à livrer, on choisit patch,
   minor ou major, puis « Créer ».
2. **En cas de conflit**, rien n'est poussé. Un encadré montre le commit qui bloque, les fichiers en conflit et les
   commits probablement nécessaires avant lui. « Ajouter et réessayer » les ajoute à la sélection et relance.
3. **Nouvelle release** : la branche créée apparaît ici, avec le nombre de commits qu'elle ajoute.
   « Passer X en staging » lance le déploiement.
4. **Staging** : une fois le déploiement réussi, « Passer X en prod… » ouvre un récapitulatif. Il faut retaper le
   numéro de version pour activer le bouton. Le bouton n'est disponible que si le dernier déploiement staging a réussi.
5. **Jira** : le récapitulatif prod liste aussi les tickets Jira qui passeront en Released. Une fois la prod
   réussie, la carte Prod met Jira à jour toute seule (voir plus bas).
6. **Autre version…** (cartes Staging et Prod) déploie n'importe quelle release : retour arrière, redéploiement.
   Le récapitulatif prod signale une version qui n'est pas celle en staging, et liste les commits que la prod
   perdrait en cas de retour arrière.
7. **Derniers déploiements** suit les runs GitHub. La page se rafraîchit toute seule toutes les 10 s pendant un
   déploiement.

Entre deux cartes, `+N` compte les commits que la carte de gauche ajoute à celle de droite.

## Comment ça marche

### Ce qui tourne en staging et en prod

Kourier lit les 300 derniers runs du workflow `workflow-deploy-ecs-service.yml` (`gh run list`) et garde ceux
intitulés `Trigger CD: services/purchase → prod` (ou `→ staging`). La version d'un environnement est la branche du
dernier run réussi. Si aucun run purchase réussi n'est dans ces 300, la version affichée est « inconnue ».

À chaque chargement et à chaque « Rafraîchir », Kourier lance `git fetch origin --prune` dans le clone. Comptez
environ 7 s.

### Les commits « À livrer »

```bash
git log --no-merges --cherry-pick --right-only --reverse origin/<prod>...origin/main -- services/purchase
```

On obtient les commits de `main` absents de la branche en prod, qui touchent `services/purchase`. `--cherry-pick`
écarte déjà ceux que la prod contient sous un autre SHA. Kourier retire ensuite ceux qui sont déjà livrés d'une autre
façon (`dropShipped` dans `src/releases/release-rules.ts`) :

- même numéro de PR `(#NNN)` dans un commit de la prod ;
- ou même commit d'origine, lu dans la ligne `(cherry picked from commit …)` qu'ajoute `git cherry-pick -x`.

### Le numéro de version

Le patch, minor ou major s'applique à **la plus haute** branche `release/purchase/*` existante, pas à celle en prod.
Un numéro déjà pris par une branche en staging n'est donc jamais réutilisé.

### La création d'une branche

1. Un worktree temporaire est créé dans le dossier temporaire du système, à partir de la branche en prod.
2. Les commits cochés y sont appliqués avec `git cherry-pick -x`, dans l'ordre de `main`.
3. La branche est poussée sur `origin`.
4. Le worktree et la branche locale sont supprimés, que la création ait réussi ou non.

Votre copie de travail kolecto n'est jamais touchée.

### Les conflits et les commits suggérés

Quand un cherry-pick échoue :

1. `git diff --name-only --diff-filter=U` donne les fichiers en conflit.
2. Kourier cherche les commits « À livrer » qui ont touché ces fichiers **avant** le commit bloquant, avec la même
   requête que plus haut, limitée à ces fichiers.
3. `git cherry-pick --abort`, le worktree est supprimé, rien n'est poussé.

Exemple : `fix(purchase): circular deps (#23642)` modifiait deux fichiers créés par
`feat(purchase): add declare-payment endpoint (#23176)`, absent de la prod. La recherche renvoie #23176, et la release
passe avec les deux commits.

C'est une heuristique, avec ses limites :

- **Un niveau à la fois** : si le commit suggéré dépend lui-même d'un autre, le réessai bloque sur ce dernier.
- **Seulement les conflits de texte** : un commit qui appelle une fonction ajoutée par un commit non sélectionné
  s'applique sans conflit. C'est le build ou la staging qui le révèle.
- **Seulement les commits purchase** : une dépendance hors `services/purchase` n'est pas suggérée.

### Le déploiement

```bash
gh workflow run workflow-deploy-ecs-service.yml --ref release/purchase/X.Y.Z \
  -f service_path=services/purchase -f deployment_environment=staging   # ou prod
```

Même workflow et même branche pour staging et prod : seul `deployment_environment` change.
`keep_service_image_tag` n'est jamais passé (il vaut `false` par défaut).

Garde-fous :

- pour déployer en prod, il faut retaper le numéro de version. Le serveur le vérifie aussi : un appel direct à l'API
  (`curl`, script) sans la bonne version est refusé ;
- « Passer en prod » n'est proposé que si le dernier déploiement staging a réussi ;
- la page ne lance qu'un déploiement à la fois par environnement.

### Jira

Quand une release est en prod, ses tickets reçoivent la version `purchase-X.Y.Z` (champ « Versions corrigées ») et
passent en Released.

- **Les tickets** : ceux des commits qui modifient `services/purchase` et que la release ajoute à la version
  d'avant en prod. Le `+N` compte tout l'historique de la branche ; Jira n'en garde que le service déployé sur l'ECS.
  La clé (`DEP-1101`) est cherchée dans le titre et le message du commit, puis dans le nom de branche et le titre de
  sa PR. Jamais dans la description de la PR.
- **Tickets DEP** : chaque ticket passe en Released (sauf s'il est Annulé), puis reçoit la version, sans perdre ses
  autres versions. La version est créée si besoin, et marquée livrée à la date du jour quand tous les tickets l'ont.
  Un ticket qui a déjà la version n'est plus touché, même si quelqu'un le ressort de Released.
- **Tickets des autres projets (BUG…)** : pas de version, seulement le statut. Kourier ne passe en Released que les
  tickets en « Terminé / Next release » ; les autres (un bug rouvert, par exemple) restent où ils sont, marqués
  « Non déplacé ».
- **Quand** : la carte Prod le fait dès qu'elle voit des tickets à mettre à jour pour la version en prod, une fois par
  chargement de la page. Si la page était fermée à la fin du déploiement, c'est fait à la prochaine ouverture. En cas
  d'erreur (droits, jeton expiré), « Réessayer » relance.
- **Garde-fou** : le serveur n'accepte que la version en prod et celle d'avant, lues dans les runs GitHub.
- **Retour arrière** : la version déployée n'ajoute aucun commit, donc aucun ticket ne bouge.
- Au premier lancement avec un jeton, la version déjà en prod est traitée comme les autres.

Kourier relit l'état de chaque ticket dans Jira avant d'agir, et agit avec votre compte : l'historique des tickets
montre qui a livré. Créer la version demande le droit « Gérer les versions » dans DEP.

### Ce que Kourier fait sur votre machine et sur GitHub

- Dans le clone kolecto : `git fetch --prune`, qui met à jour les branches distantes sans toucher aux branches
  locales, et un worktree avec une branche temporaires, supprimés après chaque création.
- Sur GitHub, en votre nom : le push des branches de release et le lancement des déploiements.

### Sécurité

Kourier peut déployer en prod, donc :

- il n'écoute que sur `127.0.0.1` : il n'est pas joignable depuis le réseau ;
- l'API refuse les requêtes venues d'un autre site ouvert dans le navigateur (en-tête `Sec-Fetch-Site`) et celles
  qui arrivent sous un autre nom d'hôte (DNS rebinding) : voir `src/same-origin.guard.ts`. `curl` reste autorisé.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| Erreur git qui mentionne un chemin au chargement | Le clone n'est pas dans `~/Developer/kolecto` : lancer avec `KOLECTO_DIR` |
| Push refusé qui mentionne le scope `workflow` | Lancer `gh auth refresh -s workflow` |
| Prod ou staging « inconnue » | Aucun déploiement purchase réussi parmi les 300 derniers runs du workflow |
| « La branche X existe déjà » | Quelqu'un l'a créée entre-temps, ou une branche locale porte ce nom dans votre clone : rafraîchir |
| Kourier ne démarre pas, port occupé | Lancer avec `PORT=4322` |

## Développer

Lancer les deux, chacun redémarre à chaque modification, puis ouvrir http://localhost:5173 (Vite envoie `/api` à Nest) :

```bash
pnpm start:dev   # l'API
pnpm start:web   # la page
```

### Le code

`src/contract.ts` est la source unique de l'API : chaque route avec sa méthode, son chemin, son entrée et sa sortie
(schémas Zod). Les contrôleurs Nest l'implémentent avec `@Implement` (oRPC) et le client de la page est typé à partir
de lui : une modification d'un côté que l'autre ne suit pas fait échouer `tsc`. Les entrées sont validées contre lui.
Une entrée refusée, comme toute erreur, répond avec le corps Nest `{ statusCode, message, error }`.

L'API, `src/` : un dossier par fonctionnalité, chacun avec son module Nest (`app.module.ts` ne fait que les assembler).

| Dossier | Rôle |
|---|---|
| `releases/` | `state`, `pending`, `diff`, `createRelease` : commits à livrer, diff, création d'une branche. `release-rules.ts` contient les règles pures (versions, commits déjà livrés) |
| `deployments/` | `deploy` : lance le workflow de déploiement (la prod exige la version retapée) ; lit les runs pour `state` |
| `jira/` | `jiraTickets`, `jiraRelease` : tickets d'une release et mise à jour de Jira. `jira-rules.ts` contient les règles pures (clés, nom de version), `jira.client.ts` l'API REST Jira |
| `git/` | Toutes les commandes git, en méthodes nommées (`commitsToPick`, `cherryPick`, `conflictedFiles`…), et `gh`. Une commande qui échoue donne une erreur 500 avec son message |
| `config.ts` | `KOLECTO_DIR`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, validés au démarrage |

Chaque fonctionnalité garde ses schémas Zod dans `<feature>.schemas.ts` et ses tests unitaires à côté du code.

La page, `web/` : React avec Vite, composants shadcn/ui (`src/components/ui/`, générés par
`pnpm dlx shadcn@latest add`) et TanStack Query. `src/lib/orpc.ts` transforme le contrat en options de requête :
`useQuery(orpc.state.queryOptions())`, `useMutation(orpc.deploy.mutationOptions())`. `@server/*` importe depuis le
`src/` de l'API : le contrat, les schémas et les règles pures de `release-rules.ts` (pas de code Nest). Nest sert le
build, `web/dist`.

### Vérifications

```bash
pnpm test                 # unitaires, à côté du code (*.spec.ts)
pnpm test:e2e             # HTTP (test/app.e2e-spec.ts), après le build de la page
pnpm lint
pnpm format
pnpm --filter web lint
pnpm --filter web build   # vérifie les types puis construit
```

Les tests n'ont pas besoin du clone kolecto, ni de Jira.
