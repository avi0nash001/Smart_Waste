import { GoogleGenAI, Type } from '@google/genai';

function formatGeminiErrorNote(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const upper = raw.toUpperCase();
  if (upper.includes('PERMISSION_DENIED') || upper.includes('403') || upper.includes('FREE TIER IS NOT AVAILABLE')) {
    return 'Live Gemini AI requires a billing-enabled or valid API key in Settings > Secrets.';
  }
  if (upper.includes('API_KEY_INVALID') || upper.includes('401') || upper.includes('UNAUTHENTICATED')) {
    return 'The configured GEMINI_API_KEY was rejected; check Settings > Secrets.';
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
    return 'Live Gemini AI rate limit reached; please try again shortly.';
  }
  if (upper.includes('NOT_FOUND') || upper.includes('404')) {
    return 'Configured Gemini model is currently unavailable for this project.';
  }
  return 'Live Gemini AI is temporarily unreachable.';
}

function buildGroundedFallbackAnswer(question: string, context: AssistantContext, reasonNote: string): string {
  const qLower = question.toLowerCase();
  let core = '';
  if (
    qLower.includes('when') ||
    qLower.includes('pickup') ||
    qLower.includes('collect') ||
    qLower.includes('tomorrow') ||
    qLower.includes('schedule') ||
    qLower.includes('ಯಾವಾಗ') ||
    qLower.includes('कब')
  ) {
    core =
      context.language === 'kn'
        ? `ನಿಮ್ಮ ಪ್ರದೇಶ (${context.locationLabel}) ಗಾಗಿ ಮುಂದಿನ ಸಂಗ್ರಹಣೆ: ${context.nextPickupSummary}.`
        : context.language === 'hi'
        ? `आपके क्षेत्र (${context.locationLabel}) के लिए अगला संग्रहण: ${context.nextPickupSummary}।`
        : `Next verified collection for ${context.locationLabel}: ${context.nextPickupSummary}.`;
  } else if (
    qLower.includes('complaint') ||
    qLower.includes('status') ||
    qLower.includes('report') ||
    qLower.includes('ದೂರು') ||
    qLower.includes('शिकायत')
  ) {
    core = `Recent complaints on your account: ${context.recentComplaintsSummary}. You can submit or track complaints anytime in the Complaints tab.`;
  } else if (
    qLower.includes('score') ||
    qLower.includes('cleanliness') ||
    qLower.includes('ಸ್ವಚ್ಛತೆ') ||
    qLower.includes('स्वच्छता')
  ) {
    core = `Ward cleanliness indicator summary: ${context.wardCleanlinessSummary}. Scores combine collection completion rate (35%), on-time reliability (20%), complaint resolution (25%), bin health (10%), and inspections (10%).`;
  } else if (
    qLower.includes('battery') ||
    qLower.includes('batteries') ||
    qLower.includes('hazardous') ||
    qLower.includes('e-waste')
  ) {
    core = `Batteries and electronics are classified as Domestic Hazardous / E-Waste. Never put them in wet or dry bins. Hold them for your ward's Hazardous/Special collection window or drop them at a designated E-Waste smart bin station. Nearby bins: ${context.nearbyBinsSummary}.`;
  } else {
    core = `Verified municipal summary for ${context.locationLabel}: Next Pickup: ${context.nextPickupSummary} | Cleanliness: ${context.wardCleanlinessSummary} | Vehicles: ${context.activeVehiclesSummary}.`;
  }

  return `${core} (${reasonNote} Showing verified municipal database records.)`;
}

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface WasteClassificationOutput {
  predictedCategory: 'wet' | 'dry' | 'recyclable' | 'hazardous' | 'special';
  confidence: number;
  itemDetected: string;
  disposalGuidance: string;
  recyclingGuidance: string;
  safetyPrecautions: string;
  aiAvailable: boolean;
  provider: string;
  uncertaintyNote?: string;
}

export async function classifyWasteImage(
  imageBase64: string,
  mimeType: string,
  hintText?: string
): Promise<WasteClassificationOutput> {
  const ai = getClient();
  if (!ai) {
    return {
      predictedCategory: 'dry',
      confidence: 0,
      itemDetected: hintText || 'Unverified item (AI vision key not configured)',
      disposalGuidance:
        'Live AI vision analysis is unavailable because GEMINI_API_KEY is not configured. Please inspect the item manually: place food/organic scraps in Wet (Green), rinsed plastics/metal/paper in Recyclables (Teal), batteries/chemicals in Hazardous (Red), and electronics in Special E-Waste (Amber).',
      recyclingGuidance: 'Rinse containers before placing in dry recyclable collection bins.',
      safetyPrecautions: 'Do not mix batteries, sharp glass, or medical items with household wet waste.',
      aiAvailable: false,
      provider: 'manual-fallback-no-api-key',
      uncertaintyNote: 'No vision model invocation occurred; manual segregation guidance shown.',
    };
  }

  try {
    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const prompt =
      'Analyze this waste item photo for municipal solid waste segregation. ' +
      'Classify into exactly one of: wet (organic/food/garden), dry (non-recyclable wrappers/soiled paper), ' +
      'recyclable (clean plastic/glass/metal/cardboard), hazardous (batteries/paint/chemicals/medical), ' +
      'or special (e-waste/appliances/bulky). ' +
      (hintText ? `User note: ${hintText}. ` : '') +
      'Provide practical municipal disposal guidance, recycling instructions, and safety precautions if relevant. ' +
      'If the image is unclear or not waste, set confidence below 0.5 and explain uncertainty.';

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: cleanBase64,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            predictedCategory: {
              type: Type.STRING,
              description: 'One of: wet, dry, recyclable, hazardous, special',
            },
            confidence: {
              type: Type.NUMBER,
              description: 'Confidence score between 0.0 and 1.0',
            },
            itemDetected: {
              type: Type.STRING,
              description: 'Short description of detected waste item',
            },
            disposalGuidance: {
              type: Type.STRING,
              description: 'Clear municipal disposal instructions',
            },
            recyclingGuidance: {
              type: Type.STRING,
              description: 'How to prepare or recycle if applicable',
            },
            safetyPrecautions: {
              type: Type.STRING,
              description: 'Safety precautions for handling/disposal',
            },
            uncertaintyNote: {
              type: Type.STRING,
              description: 'Note if image is ambiguous or low confidence',
            },
          },
          required: ['predictedCategory', 'confidence', 'itemDetected', 'disposalGuidance', 'recyclingGuidance', 'safetyPrecautions'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const validCategories = ['wet', 'dry', 'recyclable', 'hazardous', 'special'] as const;
    const cat = validCategories.includes(parsed.predictedCategory) ? parsed.predictedCategory : 'dry';

    return {
      predictedCategory: cat,
      confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0.75,
      itemDetected: parsed.itemDetected || 'Waste item',
      disposalGuidance: parsed.disposalGuidance || 'Place in the corresponding municipal bin.',
      recyclingGuidance: parsed.recyclingGuidance || 'Ensure recyclables are clean and dry.',
      safetyPrecautions: parsed.safetyPrecautions || 'Wash hands after handling household waste.',
      aiAvailable: true,
      provider: 'gemini-4-hydrogen',
      uncertaintyNote: parsed.uncertaintyNote,
    };
  } catch (err) {
    const cleanNote = formatGeminiErrorNote(err);
    return {
      predictedCategory: 'dry',
      confidence: 0,
      itemDetected: hintText || 'Manual verification recommended',
      disposalGuidance: `${cleanNote} Please inspect the item manually: food/organic scraps go in Wet (Green), clean plastic/metal/paper go in Recyclables (Teal), and batteries/chemicals go in Hazardous (Red).`,
      recyclingGuidance: 'Separate clean paper, PET plastic, metal cans, and glass from wet food waste.',
      safetyPrecautions: 'Keep batteries, bulbs, and chemicals separate for hazardous collection.',
      aiAvailable: false,
      provider: 'error-fallback',
      uncertaintyNote: cleanNote,
    };
  }
}

export interface AssistantContext {
  userName: string;
  role: string;
  language: 'en' | 'kn' | 'hi';
  locationLabel: string;
  nextPickupSummary: string;
  recentComplaintsSummary: string;
  wardCleanlinessSummary: string;
  nearbyBinsSummary: string;
  activeVehiclesSummary: string;
}

export async function runSmartWasteAssistant(
  question: string,
  context: AssistantContext
): Promise<{ answer: string; aiAvailable: boolean; provider: string }> {
  const ai = getClient();

  const langLabel =
    context.language === 'kn' ? 'Kannada (ಕನ್ನಡ)' : context.language === 'hi' ? 'Hindi (हिन्दी)' : 'English';

  if (!ai) {
    return {
      answer: buildGroundedFallbackAnswer(
        question,
        context,
        'Live Gemini conversational API key is not configured.'
      ),
      aiAvailable: false,
      provider: 'grounded-database-fallback',
    };
  }

  try {
    const systemInstruction = `You are SmartWaste Municipal Assistant.
Respond concisely and helpfully in ${langLabel}.
CRITICAL GROUNDING RULES:
- Use ONLY the verified authorized municipal data provided below.
- NEVER invent collection times, vehicle locations, complaint IDs, or cleanliness scores that are not in the context.
- If information is missing from the context, state clearly that no verified record exists.

AUTHORIZED LIVE CONTEXT:
User: ${context.userName} (${context.role})
Location: ${context.locationLabel}
Next Pickup: ${context.nextPickupSummary}
Recent Complaints: ${context.recentComplaintsSummary}
Ward Cleanliness Score: ${context.wardCleanlinessSummary}
Nearby Smart Bins: ${context.nearbyBinsSummary}
Vehicles: ${context.activeVehiclesSummary}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: question,
      config: {
        systemInstruction,
      },
    });

    return {
      answer: (response.text || '').trim() || 'No response generated.',
      aiAvailable: true,
      provider: 'gemini-4-hydrogen',
    };
  } catch (err) {
    const cleanNote = formatGeminiErrorNote(err);
    return {
      answer: buildGroundedFallbackAnswer(question, context, cleanNote),
      aiAvailable: false,
      provider: 'grounded-error-fallback',
    };
  }
}
