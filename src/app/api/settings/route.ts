import { NextResponse } from "next/server";
import { getAppConfig, updateAppConfig } from "@/lib/config";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { requireAdmin } from "@/lib/auth-utils";
import { safeConfig, localTextInput } from "@/lib/family-validation";
import { internalError, unauthorized, forbidden } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { OpenAIInstance } from "@/types/api";

const logger = createLogger('api:settings');

export const dynamic = 'force-dynamic';

export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session?.user) return unauthorized();
    const config = getAppConfig();
    if (!requireAdmin(session)) return NextResponse.json({aiProvider:config.aiProvider,timeouts:config.timeouts});
    return NextResponse.json(safeConfig(config));
}

export async function POST(req: Request) {
    const session = await getServerSession(authOptions);
    if (!session?.user) return unauthorized();
    if (!requireAdmin(session)) return forbidden();
    try {
        const body = await req.json();
        const { validateProviderUrls } = await import("@/lib/family-validation");
        if(body.localText){
            body.localText=localTextInput.parse(body.localText);
            if(body.localText.apiKey==='********') body.localText.apiKey=getAppConfig().localText?.apiKey || '';
        }
        validateProviderUrls(body);
        const currentConfig = getAppConfig();

        // Don't save masked keys if they somehow get sent back (for Gemini)
        if (body.gemini?.apiKey === '********') {
            // 保留原有的 API Key
            body.gemini.apiKey = currentConfig.gemini?.apiKey;
        }

        // For OpenAI instances, preserve original keys for masked entries
        if (body.openai?.instances) {
            const currentInstances = currentConfig.openai?.instances || [];
            body.openai.instances = body.openai.instances.map((instance: OpenAIInstance) => {
                if (instance.apiKey === '********') {
                    // 查找原有实例并保留其 API Key
                    const originalInstance = currentInstances.find((i: OpenAIInstance) => i.id === instance.id);
                    return {
                        ...instance,
                        apiKey: originalInstance?.apiKey || '',
                    };
                }
                return instance;
            });
        }

        // For Azure, preserve original key if masked
        if (body.azure?.apiKey === '********') {
            body.azure.apiKey = currentConfig.azure?.apiKey;
        }

        const updatedConfig = updateAppConfig(body);
        return NextResponse.json(safeConfig(updatedConfig));
    } catch (error) {
        logger.error({ error }, 'Failed to update settings');
        return internalError("Failed to update settings");
    }
}


