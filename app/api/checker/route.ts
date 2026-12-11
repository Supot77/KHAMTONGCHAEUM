import { checkerCommand } from '@/lib/checker-service';
import { body, errorResponse, json } from '@/lib/http';
import { languageProvider, roomStore } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const input = await body(request);
    return json(
      await checkerCommand(await roomStore(), languageProvider(), input)
    );
  } catch (error) {
    return errorResponse(error);
  }
}
