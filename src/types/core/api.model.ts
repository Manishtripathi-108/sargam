import type { LyricsProviderId } from './lyrics.model';

/** Supported music providers exposed by the API. */
export type MusicProvider = 'saavn' | 'gaana' | 'qobuz' | 'tidal';

/** HTTP methods used by API routes. */
export type ApiHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

/** Primitive value types accepted by query parameters. */
export type QueryParamType = 'string' | 'number' | 'boolean';

/** Describes a query parameter accepted by an API route. */
export interface ApiQueryParam {
    name: string;
    type: QueryParamType;
    description?: string;
    required?: boolean;
    options?: readonly string[];
    default?: string | number | boolean;
    min?: number;
    max?: number;
}

/** A specific capability or option that a provider does not support. */
export interface UnsupportedProviderCapability {
    capability: string;
    reason: string;
}

/** Provider support for a particular route. */
export type ProviderRouteSupport =
    | 'supported'
    | {
          status: 'partial';
          unsupported: UnsupportedProviderCapability[];
      }
    | {
          status: 'unsupported';
          reason: string;
      };

/** Support status for every provider on a route. */
export type RouteProviderSupport = Record<MusicProvider, ProviderRouteSupport>;

/** A single API endpoint and its provider compatibility. */
export interface ApiRoute {
    method: ApiHttpMethod;
    /** Route path, including Fastify-style parameters such as `:id`. */
    path: string;
    description: string;
    queryParams?: ApiQueryParam[];
    providers: RouteProviderSupport;
    lyricsProviders?: Record<LyricsProviderId, ProviderRouteSupport>;
}

/** A group of related API routes. */
export interface ApiFeature {
    name: string;
    description: string;
    routes: ApiRoute[];
}

/** Payload wrapped inside `ApiDiscoveryResponse['data']`. */
export interface ApiDiscoveryPayload {
    name: string;
    version: string;
    defaultProvider: MusicProvider;
    providers: MusicProvider[];
    features: ApiFeature[];
}

/** Complete response returned by `GET /api`. */
export interface ApiDiscoveryResponse {
    success: boolean;
    data: ApiDiscoveryPayload;
}
