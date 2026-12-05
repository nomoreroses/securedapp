<div align="center">

# 🛡️ SecuredApp — Secure Disk Eraser

**Formatage sécurisé de disques externes : on écrase, puis on reformate.**

Avant réemploi, don ou revente.

![Electron](https://img.shields.io/badge/Electron-41-47848F?logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Plateformes](https://img.shields.io/badge/macOS%20%7C%20Windows-lightgrey)

</div>

> [!CAUTION]
> L'effacement est **irréversible**. Vérifiez deux fois le disque choisi.
> Projet personnel, **pas encore validé sur du matériel réel** après les dernières corrections : testez d'abord sur une clé USB sans importance.

## ✨ Bien plus propre qu'un formatage de base

Un formatage rapide réinitialise surtout l'index des fichiers : les données restent souvent **récupérables avec un logiciel gratuit**. SecuredApp les **écrase** avant de reformater.

| | Formatage rapide | SecuredApp |
|---|:---:|:---:|
| Disque réutilisable | ✅ | ✅ |
| Contenu écrasé | ❌ | ✅ |
| Récupération de fichiers par logiciel (disque dur) | ⚠️ Souvent possible | 🔒 Plus rien à retrouver dans les zones écrasées |

Sur SSD et clé USB, c'est aussi bien plus poussé qu'un formatage rapide, mais des blocs de réserve peuvent échapper à l'écrasement.

## 🔐 Formatage sécurisé

Plus qu'un formatage rapide : SecuredApp **écrase le contenu du disque** avant de le reformater.

| | |
|---|---|
| 🧨 **Écrasement réel** | Zéros sur disque, ou 3 passes sur disque dur Mac quand `secureErase` est disponible |
| 🛑 **Pas de faux succès** | Un écrasement refusé ou interrompu est signalé en échec |
| 🔒 **Disque revérifié** | Seul un disque externe détecté à l'instant peut être effacé |
| 📚 **Référence** | Écrasement logique, du type visé par le niveau *Clear* du [NIST SP 800-88](https://csrc.nist.gov/pubs/sp/800/88/r2/final) |

> [!IMPORTANT]
> SecuredApp **n'est ni certifié ni validé** par le NIST ou l'ANSSI, et ne vérifie pas le résultat après écriture.
> Pour un effacement à prouver (données de santé, obligation contractuelle), utilisez un [produit certifié par l'ANSSI](https://cyber.gouv.fr/offre-de-service/solutions-certifiees-et-qualifiees/comprendre-levaluation-de-securite/certification-de-produits/).

## 📸 Aperçu

Captures du mode démo (disques fictifs).

| Accueil | Disque sélectionné |
|---|---|
| ![Accueil](docs/screenshots/01-accueil.png) | ![Sélection](docs/screenshots/02-disque-selectionne.png) |
| **Effacement en cours** | **Terminé** |
| ![En cours](docs/screenshots/03-effacement.png) | ![Terminé](docs/screenshots/04-termine.png) |

## ✨ Fonctionnalités

- 🔌 Liste uniquement les disques externes (USB seulement sous Windows)
- 🔒 Nouvelle vérification du disque juste avant d'effacer
- ⚠️ Confirmation avant effacement
- 📜 Journal et état de l'opération
- ❌ Un effacement interrompu ou refusé est signalé comme un échec

## 🧨 Méthodes d'effacement

| Système | Type | Méthode | Format final |
|---|---|---|---|
| macOS | HDD | `diskutil secureErase 4` (3 passes), sinon écriture de zéros | ExFAT |
| macOS | SSD / flash | 1 passe de zéros sur tout le disque (`dd`) | ExFAT |
| Windows | Tous (USB) | `diskpart clean all` (zéros) | ExFAT |

### Limites

- Sur un **SSD ou une clé USB**, les blocs de réserve ne sont pas accessibles : un effacement total ne peut pas être garanti. Pour des données sensibles, utilisez l'outil du fabricant (Secure Erase / Sanitize) ou détruisez le support.
- Aucune **relecture de vérification** ni certificat d'effacement.
- La barre de progression est **indicative**.
- Aucune certification (NIST, ANSSI, etc.).

## 🚀 Installation

Prérequis : [Node.js](https://nodejs.org/) 22.12 ou plus récent.

```bash
git clone https://github.com/nomoreroses/securedapp.git
cd securedapp
npm install
npm run dev        # application de bureau en développement
```

| Commande | Rôle |
|---|---|
| `npm run dev` | Lance l'application |
| `npm run build` | Compile l'interface |
| `npm run lint` | Vérifie le code |
| `npm run dist` | Crée l'application macOS (dossier `release/`) |
| `npm run dist:win` | Crée l'installateur Windows |

L'application demande les droits administrateur au moment d'effacer.

## 🗂️ Structure

```
electron-main.cjs   Détection des disques et effacement
preload.cjs         Pont sécurisé entre l'interface et le système
src/App.tsx         Interface
```

## 🗺️ Pistes d'amélioration

- [ ] Tests sur matériel réel (macOS et Windows)
- [ ] Progression réelle
- [ ] Vérification après effacement
- [ ] Rapport d'effacement exportable
- [ ] Interface en français

---

Créé avec l'aide d'outils d'IA (Gemini, Claude).
