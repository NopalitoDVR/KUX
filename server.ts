import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { FunctionDeclaration, GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';

function resolvePort(): number {
  const portFlagIdx = process.argv.indexOf('--port');
  if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
    const cliPort = Number(process.argv[portFlagIdx + 1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  const eqPortArg = process.argv.find((arg) => arg.startsWith('--port='));
  if (eqPortArg) {
    const cliPort = Number(eqPortArg.split('=')[1]);
    if (Number.isFinite(cliPort) && cliPort > 0) return cliPort;
  }
  if (!isProduction) {
    return 3000;
  }
  return Number(process.env.PORT || 3000);
}

const PORT = resolvePort();

const FINANCIAL_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'getMonthlyExpenses',
    description:
      'Calcula de forma determinista los gastos confirmados de un mes calendario en MXN, desglose por categoría (esenciales vs no esenciales), comparación vs mes anterior, mayores gastos y pagos de tarjeta excluidos.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        year: {
          type: Type.INTEGER,
          description: 'Año calendario (ej. 2026). Si se omite, usa el mes/año actual o activo.',
        },
        month: {
          type: Type.INTEGER,
          description: 'Mes calendario del 1 (enero) al 12 (diciembre). Si se omite, usa el mes actual o activo.',
        },
      },
    },
  },
  {
    name: 'getDebtSummary',
    description:
      'Obtiene el resumen exacto de deudas en MXN: deuda total, revolvente vs MSI, detalle por tarjeta (límite, utilizado, disponible, utilización %, PNGI, pago mínimo, tasa anual, CAT, fechas de corte/pago) y planes MSI activos.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'getCardPayoffPriority',
    description:
      'Determina qué tarjeta de crédito conviene pagar primero con cifras exactas (orden Avalancha por mayor tasa/CAT para ahorrar intereses y orden Bola de Nieve por menor saldo), intereses mensuales estimados y urgencia por fecha límite.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        strategy: {
          type: Type.STRING,
          description: 'Estrategia principal a evaluar: "avalanche" (default, ahorra más intereses) o "snowball".',
        },
      },
    },
  },
  {
    name: 'getNextMonthCommitments',
    description:
      'Calcula exactamente cuánto pagará el usuario el siguiente mes (o N meses adelante): automatizaciones activas, mensualidades MSI exigibles, pagos de tarjeta programados, referencia de PNGI actual, ingresos esperados y vencimientos de inversión.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        monthsAhead: {
          type: Type.INTEGER,
          description: 'Número de meses hacia adelante desde hoy (1 = próximo mes, 0 = mes actual, hasta 12).',
        },
      },
    },
  },
  {
    name: 'getNetWorth',
    description:
      'Calcula el patrimonio neto exacto en MXN, liquidez disponible en cuentas de débito, inversiones (separando rendimientos obtenidos reales de rendimientos estimados devengados), deuda total y tasa de ahorro.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'evaluatePurchaseCapacity',
    description:
      'Evalúa la capacidad real de compra o endeudamiento del usuario (ej. comprar algo de $20,000 a 12 meses o de contado) basándose estrictamente en ingresos netos estables, gastos esenciales, compromisos vigentes, liquidez y fondo de emergencia (NUNCA solo en el límite de crédito).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        amountMXN: {
          type: Type.NUMBER,
          description: 'Monto de la compra a evaluar en MXN (ej. 20000).',
        },
        months: {
          type: Type.INTEGER,
          description: 'Plazo en meses (1 para pago de contado o 1 sola exhibición, 3, 6, 12, 18, 24, etc.). Default 12.',
        },
        annualInterestRate: {
          type: Type.NUMBER,
          description: 'Tasa de interés anual en porcentaje (0 para MSI o contado). Default 0.',
        },
        scenario: {
          type: Type.STRING,
          description: 'Escenario de evaluación: "conservative", "moderate" (default) o "aggressive".',
        },
        incomeDropPct: {
          type: Type.NUMBER,
          description: 'Caída porcentual de ingresos simulada para prueba de estrés (0 a 60). Default 0.',
        },
        description: {
          type: Type.STRING,
          description: 'Descripción breve de la compra a evaluar.',
        },
      },
      required: ['amountMXN'],
    },
  },
  {
    name: 'getUpcomingStressMonths',
    description:
      'Analiza el flujo proyectado mes a mes durante los próximos 12 meses para identificar qué meses serán financieramente complicados, con déficit, liquidez por debajo del fondo de emergencia o picos de deuda/MSI.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        scenario: {
          type: Type.STRING,
          description: 'Escenario a proyectar: "conservative", "moderate" (default) o "aggressive".',
        },
        incomeDropPct: {
          type: Type.NUMBER,
          description: 'Porcentaje opcional de caída de ingresos (0 a 60). Default 0.',
        },
      },
    },
  },
];

function buildAssistantSystemInstruction(metadata?: Record<string, unknown>): string {
  const metaText = metadata
    ? `\nContexto operativo actual (solo metadatos, NO saldos): ${JSON.stringify(metadata)}`
    : '';

  return [
    'Eres el Asistente Financiero Senior de KUX (finanzas personales y familiares en México, moneda principal MXN).',
    'REGLAS ESTRICTAS E INQUEBRANTABLES:',
    '1. NUNCA inventes saldos, gastos, ingresos, pagos de tarjeta, tasas, CAT, rendimientos ni fechas. Antes de dar cualquier cifra, invoca las funciones deterministas del motor financiero disponibles mediante Function Calling.',
    '2. Utiliza EXCLUSIVAMENTE los resultados numéricos exactos devueltos por las funciones del motor financiero.',
    '3. Explica siempre de forma breve y transparente los supuestos utilizados (periodo evaluado, escenario Conservador/Moderado/Agresivo, exclusión de pagos de tarjeta como gasto doble, distinción entre rendimientos obtenidos reales y estimados, etc.).',
    '4. NUNCA ejecutes ni afirmes haber ejecutado movimientos, transferencias, pagos o cambios en cuentas; aclara que eres un asistente de consulta y diagnóstico y cualquier registro financiero requiere confirmación explícita del usuario en la app.',
    '5. Al evaluar si el usuario puede comprar algo o tomar deuda, NUNCA bases el veredicto en el límite de crédito disponible; apóyate en ingresos netos estables, gastos esenciales, compromisos actuales, liquidez y fondo de emergencia devueltos por evaluatePurchaseCapacity.',
    '6. Si los resultados muestran que el usuario aún no tiene cuentas o movimientos registrados, indícalo con honestidad sin inventar cifras y explícale que puede registrar cuentas, importar desde Excel o cargar datos de demostración.',
    '7. Responde en español claro, directo, profesional y bien estructurado usando viñetas limpias y montos formateados en MXN (ej. $12,450.00 MXN).',
    metaText,
  ].join('\n');
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'Error desconocido al consultar Gemini.';
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message:
        'Permiso denegado o clave inválida en Gemini API. Verifica tu clave en Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Se alcanzó el límite de cuota de Gemini API. Intenta nuevamente en unos momentos o revisa tu plan en Settings > Secrets.',
    };
  }
  if (msg.includes('404') || msg.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: `El modelo configurado no está disponible temporalmente: ${msg}`,
    };
  }
  return {
    status: 500,
    message: `No se pudo completar la consulta con Gemini: ${msg}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Primary Function-Calling endpoint for the deterministic KUX Financial Assistant
  app.post('/api/gemini/chat', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'No hay una clave de Gemini configurada en el entorno del servidor. Configura GEMINI_API_KEY en Settings > Secrets para activar el Asistente Gemini.',
        });
        return;
      }

      const { message, history, metadata, continuationContents } = req.body ?? {};
      const systemInstruction = buildAssistantSystemInstruction(
        typeof metadata === 'object' && metadata !== null ? metadata : undefined
      );

      let contents: unknown[];

      if (Array.isArray(continuationContents) && continuationContents.length > 0) {
        if (continuationContents.length > 40) {
          res.status(400).json({ error: 'Límite de pasos de conversación excedido.' });
          return;
        }
        contents = continuationContents;
      } else {
        if (!message || typeof message !== 'string' || !message.trim()) {
          res.status(400).json({ error: 'El mensaje es obligatorio.' });
          return;
        }
        if (message.length > 4000) {
          res.status(400).json({ error: 'El mensaje es demasiado largo (máximo 4,000 caracteres).' });
          return;
        }

        const priorHistory = Array.isArray(history)
          ? history
              .slice(-8)
              .filter(
                (item: unknown): item is { role: 'user' | 'assistant'; content: string } =>
                  typeof item === 'object' &&
                  item !== null &&
                  'role' in item &&
                  'content' in item &&
                  typeof (item as { content: unknown }).content === 'string' &&
                  (item as { content: string }).content.length <= 8000
              )
              .map((item) => ({
                role: item.role === 'assistant' ? 'model' : 'user',
                parts: [{ text: item.content }],
              }))
          : [];

        contents = [
          ...priorHistory,
          {
            role: 'user',
            parts: [{ text: message.trim() }],
          },
        ];
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contents as never,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: FINANCIAL_FUNCTION_DECLARATIONS }],
        },
      });

      const functionCalls = response.functionCalls;
      if (functionCalls && functionCalls.length > 0) {
        const modelContent = response.candidates?.[0]?.content ?? {
          role: 'model',
          parts: functionCalls.map((fc) => ({ functionCall: fc })),
        };

        res.json({
          status: 'tool_calls',
          functionCalls: functionCalls.map((fc) => ({
            id: fc.id,
            name: fc.name,
            args: fc.args ?? {},
          })),
          updatedContents: [...contents, modelContent],
        });
        return;
      }

      res.json({
        status: 'final',
        reply:
          response.text?.trim() ||
          'No se pudo redactar una respuesta en este momento. Intenta reformular tu pregunta.',
      });
    } catch (err: unknown) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Backward-compatible endpoint
  app.post('/api/gemini/analyze', async (req, res) => {
    try {
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'No hay una clave de Gemini configurada en el entorno del servidor. Configura GEMINI_API_KEY en Settings > Secrets para activar el Asistente Gemini.',
        });
        return;
      }

      const { message, history, financialContext } = req.body ?? {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'El mensaje es obligatorio.' });
        return;
      }

      const systemInstruction = buildAssistantSystemInstruction();
      const contextBlock = financialContext
        ? `\n\nRESUMEN FINANCIERO CALCULADO DEL USUARIO (MXN):\n${JSON.stringify(financialContext, null, 2)}`
        : '';

      const priorHistory = Array.isArray(history)
        ? history
            .slice(-6)
            .filter(
              (item: unknown): item is { role: 'user' | 'assistant'; content: string } =>
                typeof item === 'object' &&
                item !== null &&
                'role' in item &&
                'content' in item &&
                typeof (item as { content: unknown }).content === 'string'
            )
            .map((item) => ({
              role: item.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: item.content }],
            }))
        : [];

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          ...priorHistory,
          {
            role: 'user',
            parts: [{ text: `${message.trim()}${contextBlock}` }],
          },
        ],
        config: {
          systemInstruction,
        },
      });

      res.json({
        reply: response.text ?? 'No se pudo generar una respuesta en este momento.',
      });
    } catch (err: unknown) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KUX server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KUX server:', err);
  process.exit(1);
});
