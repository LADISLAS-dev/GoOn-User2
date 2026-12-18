# GoOn AI Meeting Assistant — Couche fournisseurs IA

## Emplacement

```text
backend/services/ai/
├── aiProviderService.js        # Orchestrateur (routage, fallback, erreurs)
└── providers/
    ├── index.js                # Registre des fournisseurs
    ├── providerUtils.js        # Prompts système, construction de requêtes
    ├── openaiProvider.js
    ├── geminiProvider.js
    ├── claudeProvider.js
    ├── deepseekProvider.js
    └── localProvider.js        # Ollama / modèle local
```

> Le fichier existant `backend/services/aiProviderService.js` (routes `/ai` actuelles) n'est pas modifié. La nouvelle couche est dédiée au Meeting Assistant.

## Configuration

Les réglages viennent de `MeetingSettings` (par entreprise), avec surcharge possible par variables d'environnement :

| Champ | Rôle | Défaut |
|---|---|---|
| `provider` | Fournisseur principal (`openai`, `gemini`, `claude`, `deepseek`, `local`) | `openai` (ou `MEETING_AI_PROVIDER`) |
| `model` | Modèle principal | modèle par défaut du fournisseur |
| `fallbackProvider` | Fournisseur de secours | vide |
| `fallbackModel` | Modèle de secours | modèle par défaut du fournisseur de secours |
| `temperature` | Créativité (0 à 2) | `0.3` |
| `maxTokens` | Limite de tokens (64 à 32000) | `1200` |
| `language` | Langue de réponse | `fr` (ou `MEETING_AI_LANGUAGE`) |

Clés d'environnement attendues par fournisseur :

| Fournisseur | Modèle par défaut | Variables |
|---|---|---|
| `openai` | `gpt-4o-mini` | `OPENAI_API_KEY` ou `AI_API_KEY` |
| `gemini` | `gemini-1.5-flash` | `GEMINI_API_KEY` ou `GOOGLE_AI_API_KEY` |
| `claude` | `claude-3-5-sonnet` | `ANTHROPIC_API_KEY` |
| `deepseek` | `deepseek-chat` | `DEEPSEEK_API_KEY` |
| `local` | `llama3.1:8b` | `OLLAMA_BASE_URL` ou `LOCAL_AI_BASE_URL` |

## Tâches exposées

| Fonction | Tâche interne | Type de requête |
|---|---|---|
| `generateSummary(input, settings, options)` | `summary` | chat |
| `transcribeAudio(input, settings, options)` | `transcription` | transcription |
| `extractTasks(input, settings, options)` | `task_extraction` | chat |
| `analyzeMeeting(input, settings, options)` | `analysis` | chat |
| `generateCoachFeedback(input, settings, options)` | `coach` | chat |
| `updateMemory(input, settings, options)` | `memory_update` | chat |

Chaque fonction retourne :

```js
{
  ok: true,
  task: 'summary',
  provider: 'claude',
  model: 'claude-3-5-sonnet',
  role: 'fallback',
  result: { ... },
  attempts: 2,
  failures: [{ provider: 'openai', model: 'gpt-4o-mini', code: 'AI_TIMEOUT', status: 504 }],
  config: { ... }
}
```

## Fallback et erreurs

- Chaîne : fournisseur principal puis fournisseur de secours (si différent ou modèle différent).
- Chaque échec est collecté sans exposer de secret ni de message fournisseur brut.
- Si tous échouent : erreur `AI_PROVIDER_UNAVAILABLE` (HTTP 503) avec `failures`.
- Erreurs de configuration : `AI_PROVIDER_UNKNOWN`, `AI_CONFIG_INVALID`, `AI_TASK_UNKNOWN` (HTTP 400).
- Tests : injecter `options.executors[providerName] = async (request) => ...` pour simuler succès/échec/fallback sans réseau.

## Phase 1.5 : aucun appel réseau

Les méthodes `execute()` des fournisseurs lèvent `AI_PROVIDER_DISABLED` (503). Seules la configuration, la construction de requête (`createTaskRequest`), le routage et le fallback sont testés.

Pour la Phase 2 :

1. Implémenter `execute(request, { fetchImpl, env })` par fournisseur avec timeout et clé d'API côté serveur.
2. Brancher `AIUsageLedger` et `meetingAnalyticsService.recordMeetingAnalytics`.
3. Ajouter les prompts versionnés et la validation JSON Schema des sorties.
4. Ajouter un disjoncteur par fournisseur et des tests de contrat.
5. Ne jamais accepter la clé d'API depuis le client.
