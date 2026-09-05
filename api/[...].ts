import {
  DELETE as deleteConversationContext,
  GET as getConversationContext,
  POST as postConversationContext,
} from "../app/api/family/conversation-context/route.js";
import { GET as getFamilyHome } from "../app/api/family/home/route.js";
import { DELETE as deleteFamilyLink, POST as postFamilyLink } from "../app/api/family/link/route.js";
import { GET as getPocValidation } from "../app/api/family/poc-validation/route.js";
import {
  GET as getFamilyProfile,
  PATCH as patchFamilyProfile,
} from "../app/api/family/profile/route.js";
import { GET as getFamilyRecords } from "../app/api/family/records/route.js";
import {
  GET as getFamilySettings,
  PATCH as patchFamilySettings,
} from "../app/api/family/settings/route.js";
import { POST as postDemoAnalyze } from "../app/api/demo/analyze/route.js";
import { GET as getDemoMessage, POST as postDemoMessage } from "../app/api/demo/message/route.js";
import { GET as getDemoRecords } from "../app/api/demo/records/route.js";
import { POST as postDemoRealtime } from "../app/api/demo/realtime/route.js";
import { POST as postCallResults } from "../app/api/internal/call-results/route.js";
import { POST as postFamilyCareSettings } from "../app/api/internal/family-care-settings/route.js";
import { POST as postFamilyContextInteractions } from "../app/api/internal/family-context-interactions/route.js";
import { POST as postFamilyConversationContext } from "../app/api/internal/family-conversation-context/route.js";
import { POST as postFamilyPersons } from "../app/api/internal/family-persons/route.js";
import { POST as postObservations } from "../app/api/internal/observations/route.js";
import { POST as postSeniorEngagementCallStart } from "../app/api/internal/senior-engagement-call-start/route.js";
import { POST as postSeniorEngagementMetrics } from "../app/api/internal/senior-engagement-metrics/route.js";
import {
  dispatchVercelApiRequest,
  type VercelApiRoute,
} from "../lib/vercel-api-routing.js";

const routes = new Map<string, VercelApiRoute>([
  ["/api/demo/analyze", new Map([["POST", postDemoAnalyze]])],
  ["/api/demo/message", new Map([["GET", getDemoMessage], ["POST", postDemoMessage]])],
  ["/api/demo/records", new Map([["GET", getDemoRecords]])],
  ["/api/demo/realtime", new Map([["POST", postDemoRealtime]])],
  ["/api/family/conversation-context", new Map([
    ["GET", getConversationContext],
    ["POST", postConversationContext],
    ["DELETE", deleteConversationContext],
  ])],
  ["/api/family/home", new Map([["GET", getFamilyHome]])],
  ["/api/family/link", new Map([["POST", postFamilyLink], ["DELETE", deleteFamilyLink]])],
  ["/api/family/poc-validation", new Map([["GET", getPocValidation]])],
  ["/api/family/profile", new Map([
    ["GET", getFamilyProfile],
    ["PATCH", patchFamilyProfile],
  ])],
  ["/api/family/records", new Map([["GET", getFamilyRecords]])],
  ["/api/family/settings", new Map([
    ["GET", getFamilySettings],
    ["PATCH", patchFamilySettings],
  ])],
  ["/api/internal/call-results", new Map([["POST", postCallResults]])],
  ["/api/internal/family-care-settings", new Map([["POST", postFamilyCareSettings]])],
  ["/api/internal/family-context-interactions", new Map([["POST", postFamilyContextInteractions]])],
  ["/api/internal/family-conversation-context", new Map([["POST", postFamilyConversationContext]])],
  ["/api/internal/family-persons", new Map([["POST", postFamilyPersons]])],
  ["/api/internal/observations", new Map([["POST", postObservations]])],
  ["/api/internal/senior-engagement-call-start", new Map([["POST", postSeniorEngagementCallStart]])],
  ["/api/internal/senior-engagement-metrics", new Map([["POST", postSeniorEngagementMetrics]])],
]);

export function dispatchVercelApi(request: Request) {
  return dispatchVercelApiRequest(routes, request);
}

export default {
  fetch(request: Request) {
    return dispatchVercelApi(request);
  },
};
