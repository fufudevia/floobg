<div align="center">

<img src="frontend/public/favicon.svg" alt="FlooBG Logo" width="80" height="80" />

# FlooBG

**Une plateforme de suppression de fond IA, auto-hébergée et open-source.**

Pipeline 10 passes (IS-Net · BiRefNet) avec upscaling Real-ESRGAN, file d'attente asynchrone, API REST avec gestion de clés, et une interface Next.js soignée.

[![Licence: MIT](https://img.shields.io/badge/Licence-MIT-blue.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-15+-000000?logo=next.js)](https://nextjs.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.111+-009688?logo=fastapi)](https://fastapi.tiangolo.com)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker)](https://www.docker.com)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis)](https://redis.io)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript)](https://www.typescriptlang.org)

</div>

---

## Présentation

FlooBG est une plateforme self-hosted pour supprimer l'arrière-plan de vos images grâce à l'IA. Elle repose sur un pipeline 10 passes combinant IS-Net (rapide) et BiRefNet (précis), avec un upscaling Real-ESRGAN via ONNX. Tout tourne en local dans Docker — aucune image n'est envoyée vers un service externe.

---

## Fonctionnalités

### Traitement IA
- **Suppression de fond** — Pipeline 10 passes avec IS-Net (rapide) ou BiRefNet (précis)
- **Upscaling Real-ESRGAN** — Amélioration de résolution ×2 et ×4, mode CPU et GPU
- **Retouche par zone** — Canvas pinceau/gomme pour affiner les bords manuellement
- **Détection automatique de couleur** — Analyse la teinte dominante de l'image pour ajuster le seuil noir

### Interface
- **Mode Image et Lot** — Traitement unitaire ou jusqu'à 50 images en séquentiel avec suivi en temps réel
- **Aperçu Avant / Après / Comparer** — Glissière interactive pour comparer le résultat
- **Fond de remplacement** — Transparent · Blanc · Noir · Dégradé · Couleur personnalisée
- **Historique des traitements** — Drawer slide-in, 30 entrées, miniatures et paramètres
- **Thème clair / sombre** — Persisté, sans flash au chargement

### Export
- **Formats** — PNG transparent · JPG fond blanc · WebP
- **Archive ZIP** — Export natif sans dépendance externe (pur TypeScript)
- **Téléchargement individuel** — Via Blob URL (stable sur les grandes images)

### API
- **Endpoints publics** — Traitement, upscale, statut de job, santé du service
- **API externe v1** — Sécurisée par header `X-API-Key`
- **Gestion des clés** — Génération, liste, révocation depuis l'interface développeur
- **Documentation Swagger** — Accessible via le proxy Next.js sur `/backend/docs`

---

## Stack technique

| Couche | Technologie |
|---|---|
| Frontend | Next.js 15+, TypeScript, Tailwind CSS v4, Geist |
| Backend | FastAPI, Celery (pool solo), Redis 7 |
| IA | rembg (IS-Net / BiRefNet), Real-ESRGAN ONNX |
| Infra | Docker Compose — 4 services |

---

## Architecture

Toutes les requêtes API passent par un proxy Next.js — le navigateur ne contacte jamais FastAPI directement.

```
Navigateur
  └─► localhost:3000/backend/*         (frontend Next.js)
        └─► Route Handler (proxy)
              └─► http://api:8000/*    (FastAPI — réseau interne Docker)
                    └─► Worker Celery  (file Redis)
```

Cette architecture évite les problèmes CORS et fonctionne sans exposer le port 8000 à l'hôte.

---

## Démarrage rapide (Docker)

**Prérequis :** Docker + Docker Compose · Fichiers modèles ONNX dans `backend/models/`

```bash
# Cloner le dépôt
git clone https://github.com/fufudevia/floobg.git
cd floobg

# Lancer tous les services
docker compose up --build
```

Ouvrir [http://localhost:3000](http://localhost:3000).

> **Modèles IA :** `backend/models/realesrgan_x2.onnx` et `realesrgan_x4.onnx` sont nécessaires pour l'upscaling. Les modèles rembg (IS-Net / BiRefNet, ~170–970 Mo) sont téléchargés automatiquement au premier lancement et mis en cache dans le volume Docker `u2net_cache`.

### Mode développement (hot-reload)

```bash
docker compose -f docker-compose.dev.yml up --build
```

---

## Structure du projet

```
floobg/
├── backend/
│   ├── processor.py          # Pipeline IA 10 passes (FROZEN)
│   ├── upscaler.py           # Upscaler Real-ESRGAN ONNX (FROZEN)
│   ├── models/               # Poids ONNX (non versionnés dans git)
│   ├── api/
│   │   ├── main.py           # Point d'entrée FastAPI
│   │   ├── routers/          # process · upscale · jobs · gpu · apikeys
│   │   └── tasks/            # Tâches Celery
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx              # Page principale (image + lot)
│   │   │   ├── backend/[...path]/    # Proxy Route Handler Next.js
│   │   │   ├── developer/            # Interface clés API + docs
│   │   │   └── globals.css           # Design tokens (dark/light)
│   │   ├── components/               # Composants UI
│   │   ├── hooks/                    # useProcessJob · useUpscaleJob · etc.
│   │   └── lib/api.ts                # Client API typé
│   ├── .env.local.example
│   └── next.config.ts
├── docker-compose.yml
├── docker-compose.dev.yml
└── README.md
```

---

## Référence API

### Endpoints publics (sans authentification)

| Méthode | Route | Description |
|---------|-------|-------------|
| `POST` | `/backend/process` | Soumet un job de suppression de fond → retourne `job_id` |
| `POST` | `/backend/process/refine-zone` | Retouche une zone avec un masque pinceau |
| `POST` | `/backend/upscale` | Upscale Real-ESRGAN (body : `scale: 2\|4`, `mode: fast\|hd`) |
| `GET` | `/backend/jobs/{id}` | Statut du job : `queued` · `processing` · `done` · `error` |
| `GET` | `/backend/gpu-status` | Capacités GPU (`gpu_available`, `gpu_name`, `hd_x2`, `hd_x4`) |
| `GET` | `/backend/health` | Healthcheck |

### Gestion des clés API

| Méthode | Route | Description |
|---------|-------|-------------|
| `POST` | `/backend/api-keys/generate` | Génère une clé `flo_…` (body : `{"name": "..."}`) |
| `GET` | `/backend/api-keys` | Liste les clés avec leurs métadonnées |
| `DELETE` | `/backend/api-keys/{key}` | Révoque une clé |

### API externe v1 (header `X-API-Key` obligatoire)

| Méthode | Route | Description |
|---------|-------|-------------|
| `POST` | `/backend/v1/process` | Identique à `/process` |
| `POST` | `/backend/v1/upscale` | Identique à `/upscale` |
| `GET` | `/backend/v1/jobs/{id}` | Identique à `/jobs/{id}` |

Documentation interactive : [http://localhost:3000/backend/docs](http://localhost:3000/backend/docs)

---

## Variables d'environnement

### `frontend/.env.local` (copier depuis `.env.local.example`)

| Variable | Valeur par défaut | Description |
|----------|-------------------|-------------|
| `NEXT_PUBLIC_API_URL` | `/backend` | Préfixe API utilisé côté client |
| `BACKEND_URL` | `http://api:8000` | URL interne Docker pour le proxy (côté serveur uniquement) |

### Backend (via `docker-compose.yml`)

| Variable | Description |
|----------|-------------|
| `REDIS_URL` | URL de connexion Redis |
| `CORS_ORIGINS` | Origines CORS autorisées |
| `ROOT_PATH` | Chemin racine FastAPI (doit valoir `/backend` pour le proxy) |
| `OMP_NUM_THREADS` | Nombre de threads OpenMP pour le worker Celery |

---

## Notes techniques

- **Pool Celery :** doit utiliser `--pool=solo`. OpenMP/ONNX ne supporte pas le fork après initialisation.
- **Volume `u2net_cache` :** persiste les téléchargements des modèles rembg entre les redémarrages de conteneurs.
- **`processor.py` et `upscaler.py` :** cœur du pipeline IA — ne pas modifier sans tests approfondis.

---

## Licence

Ce projet est distribué sous licence [MIT](LICENSE).

---

<div align="center">
Construit avec FastAPI, Celery et Next.js.
</div>
