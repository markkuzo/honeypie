// Apsilankymų skaičius šiais metais iš Cloudflare Web Analytics (be slapukų).
// Reikia: business.json → "analytics": { "cloudflare": { "accountId", "siteTag", "siteToken" } }
// ir aplinkos kintamojo CF_API_TOKEN (teisė „Account Analytics: Read“), laikomo GitHub Secrets.
import { addDays } from './special.mjs';

const ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';
const QUERY = `query Visits($account: string!, $filter: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!) {
  viewer { accounts(filter: { accountTag: $account }) {
    rumPageloadEventsAdaptiveGroups(limit: 1, filter: $filter) { count sum { visits } }
  } }
}`;

export async function yearVisits(b, date) {
  const cf = b.analytics?.cloudflare;
  const token = process.env.CF_API_TOKEN;
  if (!cf?.accountId || !token) return null;
  let siteTag = cf.siteTag;
  if (!siteTag && cf.siteToken) {
    // siteTag nenurodytas: randamas pagal svetainės žetoną (siteToken).
    try {
      const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cf.accountId)}/rum/site_info/list?per_page=50`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
      const j = await r.json();
      siteTag = (j.result || []).find((x) => x.site_token === cf.siteToken)?.site_tag;
      if (!siteTag) throw new Error(j.errors?.map((e) => e.message).join('; ') || 'svetainė nerasta');
    } catch (e) {
      console.warn(`Nepavyko rasti Cloudflare siteTag: ${e.message}. Įrašykite jį į business.json.`);
      return null;
    }
  }
  if (!siteTag) return null;
  const yearStart = `${date.slice(0, 4)}-01-01`;
  let from = cf.since && cf.since > yearStart ? cf.since : yearStart;
  let visits = 0;
  try {
    // Dalimis po 7 dienas: API riboja vienos užklausos laikotarpį.
    while (from <= date) {
      const to = addDays(from, 6) < date ? addDays(from, 6) : date;
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: QUERY, variables: { account: cf.accountId, filter: { siteTag, date_geq: from, date_leq: to, bot: 0 } } }),
        signal: AbortSignal.timeout(20000),
      });
      const json = await res.json();
      if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join('; '));
      const g = json.data?.viewer?.accounts?.[0]?.rumPageloadEventsAdaptiveGroups?.[0];
      visits += g?.sum?.visits || 0;
      from = addDays(to, 1);
    }
  } catch (e) {
    console.warn(`Apsilankymų skaičiaus gauti nepavyko: ${e.message}`);
    return null;
  }
  return visits;
}
