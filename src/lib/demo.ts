import { and, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  comments,
  competitors,
  discussions,
  knowledgeDocuments,
  projects,
  sources,
} from "@/db/schema";
import { sha256 } from "./crypto";
import { processDiscussion } from "./pipeline";
import { indexDocument } from "./rag";
import { generateReport } from "./reports";

type DemoDiscussion = {
  title: string;
  body: string;
  community: string;
  author: string;
  daysAgo: number;
  comments?: string[];
};

const DEMO_DISCUSSIONS: DemoDiscussion[] = [
  {
    title: "Are solar panels actually worth it in the UK in 2026?",
    body: "We're in Leeds and got a quote for 12 panels + 5kWh battery at £11,400. Our electricity bill is about £180/month. I keep reading that payback is 8-10 years but with SEG rates falling I'm not sure. Has anyone done the maths recently?",
    community: "r/solarUK",
    author: "uk_homeowner_42",
    daysAgo: 1,
    comments: [
      "We installed 4.2kWp last spring and generate about 3,800 kWh/year. The battery made the biggest difference to self-consumption.",
      "Get at least three quotes. The first one we had was nearly 40% more expensive than the local MCS installer we used.",
      "Worth it for us, but don't believe the salesman's 25-year payback figures. Model it with your actual usage.",
    ],
  },
  {
    title: "Can I add a battery to my existing solar system?",
    body: "We had 10 panels installed in 2019 with a Growatt inverter. It's still working fine but we export almost everything during the day. Can I add a battery without replacing the inverter, or do I need a hybrid one? Any installer recommendations around Bristol?",
    community: "r/solarUK",
    author: "bristol_solar",
    daysAgo: 2,
    comments: [
      "Depends on the inverter. AC-coupled batteries work with any existing system; DC-coupled usually needs a hybrid inverter.",
      "We went AC-coupled with a 5.2kWh battery. Cheaper than swapping the inverter and does the job.",
    ],
  },
  {
    title: "Octopus Flux vs Intelligent Octopus Go for solar + battery",
    body: "We have 4kWp and a 9.5kWh battery, plus an EV. Currently on Flux but wondering whether Intelligent Go would be better now the export rates have changed. What are people actually earning per month?",
    community: "r/solarUK",
    author: "ev_and_pv",
    daysAgo: 3,
    comments: [
      "Flux works well for us in summer but the import rate in winter is painful. We switch to Go between October and March.",
      "Check the SEG rate you'd lose by leaving Flux. It can be a bigger swing than the cheap overnight rate.",
    ],
  },
  {
    title: "Inverter showing fault code 09 — anyone know what this means?",
    body: "Our Solax inverter has been showing error 09 since yesterday and the app says no generation. The installer isn't answering the phone. Is it safe to leave it? System is 18 months old so should still be under warranty.",
    community: "r/solarUK",
    author: "worried_in_surrey",
    daysAgo: 1,
    comments: [
      "Error 09 on Solax is usually grid voltage or grid frequency out of range. Log it with your DNO if it keeps happening.",
      "Don't open the unit yourself. Raise a warranty claim in writing and keep a record of every call.",
    ],
  },
  {
    title: "Battery degradation after 3 years — is 12% loss normal?",
    body: "GivEnergy 9.5kWh battery installed March 2022. Monitoring shows usable capacity has dropped from 9.5 to about 8.4kWh. The installer says that's within spec. Does anyone have experience claiming on the warranty for capacity loss?",
    community: "r/solarUK",
    author: "givenergy_user",
    daysAgo: 4,
    comments: [
      "Check the warranty wording — most guarantee a percentage after 10 years, not 3.",
      "Cycling it hard every day will accelerate degradation. Limiting depth of discharge helps.",
    ],
  },
  {
    title: "Looking for a reputable installer in Manchester — any recommendations?",
    body: "We've had two quotes and one was suspiciously cheap. Both companies want a deposit before a survey. Does anyone have a Manchester installer they'd actually recommend? Want MCS certified and good after-sales, not just the cheapest.",
    community: "r/solarUK",
    author: "manc_solar_newbie",
    daysAgo: 2,
    comments: [
      "Never pay a deposit before a proper survey and a written quote. That's a red flag.",
      "Check MCS and RECC membership, and ask for two local references you can actually call.",
    ],
  },
  {
    title: "Solar panel cleaning — is it worth paying for?",
    body: "Panels have been up for two years and look dusty. A local company quoted £180 to clean 14 panels. Is that reasonable and does it actually improve output much?",
    community: "r/solarUK",
    author: "dusty_panels",
    daysAgo: 6,
  },
  {
    title: "Best battery for a 4-bed house with a heat pump?",
    body: "We're planning a heat pump next year and want to size a battery now. Current usage is 5,500 kWh/year but that could double. Is 10kWh enough or should we go bigger? Considering Tesla Powerwall vs Sigenergy vs Fox ESS.",
    community: "r/solarUK",
    author: "heatpump_planning",
    daysAgo: 5,
    comments: [
      "Size for winter, not summer. Heat pumps eat electricity in December and January.",
      "Powerwall is expensive but the software is excellent. Fox ESS is much better value if budget matters.",
    ],
  },
  {
    title: "Zero VAT on solar — does it still apply to batteries added later?",
    body: "We're getting conflicting advice. Installer says adding a battery to an existing solar system is 20% VAT, another says 0%. HMRC guidance is confusing. Has anyone added a battery in the last year and what did you pay?",
    community: "r/UKPersonalFinance",
    author: "vat_confused",
    daysAgo: 4,
    comments: [
      "We added a battery in 2025 and paid 0% VAT because it was installed with other qualifying materials. If it's a standalone retrofit it can be different.",
      "Ask the installer to show you the HMRC guidance they're relying on, in writing.",
    ],
  },
  {
    title: "SEG rates are a joke now — what's everyone doing with exports?",
    body: "Our SEG rate dropped to 4p/kWh while import is 24p. Exporting is basically giving it away. Is it worth adding more battery instead of exporting, or should we look at a tariff with a better export rate?",
    community: "r/solarUK",
    author: "exporting_for_free",
    daysAgo: 7,
    comments: [
      "Move to a tariff with a proper export rate. Octopus Outgoing was 15p for us.",
      "Battery payback is now driven by import avoidance, not export income.",
    ],
  },
  {
    title: "SolarEdge inverter offline after firmware update",
    body: "Since the latest firmware update our SolarEdge inverter has been offline for five days. The monitoring portal shows no data. Installer says it's a server issue but I'm not convinced. Anyone else affected? System is 2 years old.",
    community: "r/solarUK",
    author: "solaredge_sufferer",
    daysAgo: 3,
    comments: [
      "Ours came back after a hard reboot of the inverter and the comms unit. Took two calls to support.",
      "Log everything. If it's a known firmware issue they should fix it under warranty.",
    ],
  },
  {
    title: "Planning permission for solar on a listed building",
    body: "We live in a Grade II listed cottage in a conservation area. The council says we need listed building consent for panels on a rear roof. Has anyone been through this? How long did it take and did you get approval?",
    community: "r/DIYUK",
    author: "listed_cottage",
    daysAgo: 8,
    comments: [
      "Rear roof not visible from the road is usually easier but listed building consent is still required. Get a heritage statement.",
      "Took us four months. Worth using a planning consultant.",
    ],
  },
  {
    title: "GivEnergy vs Tesla Powerwall — real-world experience?",
    body: "Comparing the GivEnergy All in One against a Tesla Powerwall 3. Price difference is about £3,500 installed. We care about reliability and warranty support more than app features. Which would you choose?",
    community: "r/solarUK",
    author: "battery_compare",
    daysAgo: 5,
    comments: [
      "GivEnergy support has been hit and miss for us. When it works it's great value.",
      "Powerwall just works. Whether that's worth £3,500 is personal.",
    ],
  },
  {
    title: "How long does a solar battery actually last?",
    body: "Every installer gives a different answer — 10 years, 15 years, 20 years. What's realistic for an LFP battery cycled once a day? Trying to work out whole-life cost before we buy.",
    community: "r/solarUK",
    author: "lifetime_question",
    daysAgo: 9,
  },
  {
    title: "Installer went bust — where do I stand on warranty?",
    body: "The company that installed our system in 2023 has ceased trading. The inverter has now failed. Manufacturer says warranty is with them, but the installer was supposed to handle the claim. Has anyone dealt with this?",
    community: "r/solarUK",
    author: "abandoned_customer",
    daysAgo: 2,
    comments: [
      "Go directly to the manufacturer with proof of purchase and the installation certificate. Most will honour it.",
      "Check if they were RECC registered — the scheme may help.",
    ],
  },
  {
    title: "Battery not charging fully since winter — normal?",
    body: "Our 5.2kWh battery only reaches about 70% in December and January. Installer says it's cold weather and limited solar. Is this expected or is something wrong?",
    community: "r/solarUK",
    author: "winter_battery",
    daysAgo: 10,
  },
  {
    title: "Solar + EV charger: Zappi or Ohme?",
    body: "We're adding an EV next month and want solar diversion. Zappi seems popular but Ohme is cheaper with Intelligent Octopus. Which works better with a home battery?",
    community: "r/evs_ireland",
    author: "ev_newbie_uk",
    daysAgo: 11,
  },
  {
    title: "Anyone else quoted £16k for 4kWp + 10kWh?",
    body: "Feels high compared to what I've seen here. Two-storey semi, straightforward roof, South facing. Is the market really this expensive now or is this a rip-off?",
    community: "r/solarUK",
    author: "quote_shock",
    daysAgo: 6,
    comments: [
      "That's high. We paid £12.5k for similar in the Midlands last year.",
      "Get more quotes. Prices vary wildly by region and installer.",
    ],
  },
  {
    title: "Export tariff with British Gas — any good?",
    body: "Currently with British Gas for supply and they've offered 6p/kWh export. Is that competitive or should I switch? We export about 2,000 kWh a year.",
    community: "r/UKPersonalFinance",
    author: "bg_customer",
    daysAgo: 12,
  },
  {
    title: "Do solar panels add value to a house?",
    body: "Thinking about selling next year. We have 4kWp and a 5kWh battery, owned outright. Did anyone see a measurable uplift in their valuation or was it just a nice-to-have for buyers?",
    community: "r/HousingUK",
    author: "selling_soon",
    daysAgo: 13,
  },
  {
    title: "Micro-inverters vs string inverter for a shaded roof",
    body: "Our roof has a chimney casting shade in the afternoon. One installer recommends Enphase micro-inverters, another says optimisers are enough. Which is the better long-term choice?",
    community: "r/solarUK",
    author: "shaded_roof",
    daysAgo: 7,
  },
  {
    title: "Fox ESS battery app stopped reporting — fix?",
    body: "The Fox ESS app has shown 'device offline' for two days. Wi-Fi is fine. Has anyone fixed this without waiting weeks for support?",
    community: "r/solarUK",
    author: "foxess_user",
    daysAgo: 1,
  },
];

const KNOWLEDGE: { title: string; url: string; content: string }[] = [
  {
    title: "How much does solar installation cost in the UK?",
    url: "https://example.com/guides/solar-installation-cost",
    content: `A typical 4kWp solar panel system in the UK costs between £7,000 and £10,000 installed, depending on region, roof complexity and panel choice. Adding a 5kWh battery typically adds £3,000 to £5,000. A 10kWh battery usually adds £5,000 to £8,000.
Prices vary because of scaffolding, roof type, inverter choice and whether the installation is a straightforward retrofit. Always obtain at least three quotes from MCS-certified installers and compare the panel, inverter and battery models, not just the headline price.
We do not publish fixed prices because every property is different. A written quote should itemise panels, inverter, battery, mounting, scaffolding, labour, commissioning and MCS certification.
Beware of large deposits before a survey. A reputable installer will survey the property and provide a written quotation before asking for a significant payment.`,
  },
  {
    title: "Choosing and sizing a home battery",
    url: "https://example.com/guides/home-battery-sizing",
    content: `Battery size should be based on evening and overnight electricity use, not total annual consumption. A typical home without a heat pump uses 3-5 kWh between sunset and sunrise; a home with a heat pump may use 8-15 kWh in winter.
Lithium iron phosphate (LFP) batteries are the most common chemistry for home storage and typically carry a warranty of 10 years or a specified number of charge cycles. Usable capacity is usually about 90-95% of nameplate capacity when new.
AC-coupled batteries can be added to an existing solar system without replacing the inverter. DC-coupled batteries require a compatible hybrid inverter and are usually more efficient.
Battery performance in winter is reduced by low temperatures and lower solar generation. It is normal for a battery to reach a lower state of charge in December and January.
Warranty terms vary: check whether the guarantee covers capacity degradation, what threshold applies, and who administers the claim if the installer ceases trading.`,
  },
  {
    title: "Smart Export Guarantee (SEG) and export tariffs explained",
    url: "https://example.com/guides/seg-export-tariffs",
    content: `The Smart Export Guarantee requires licensed electricity suppliers with more than 150,000 customers to offer a tariff for exported renewable electricity. Rates are set by each supplier and can vary from a few pence to around 15p per kWh.
To receive SEG payments you need an MCS-certified installation, a smart meter capable of half-hourly export readings, and a SEG agreement with a licensed supplier. You can switch SEG suppliers, usually without changing your import supplier.
Some import tariffs bundle a better export rate. Compare the total value of import and export together rather than the export rate alone, especially if you have an electric vehicle or battery.
Export rates change frequently. Check current rates directly with suppliers before making a decision.`,
  },
  {
    title: "Solar inverter fault codes and warranty claims",
    url: "https://example.com/guides/inverter-faults",
    content: `Common inverter fault codes include grid voltage out of range, grid frequency out of range, insulation resistance low, and communication errors. Fault code meanings differ by manufacturer; always check the manufacturer's manual for your exact model.
If an inverter reports a fault, do not open the unit. Solar DC circuits remain live during daylight. Record the fault code, the date and time, and any error messages in the monitoring app.
Raise a warranty claim in writing with the installer and the manufacturer. Keep a log of phone calls and emails. Most inverter warranties run for 5-12 years depending on the model and any extended warranty purchased.
If the installer has ceased trading, contact the manufacturer directly with proof of purchase and the MCS installation certificate. Consumer bodies such as RECC or Citizens Advice may be able to advise further.`,
  },
  {
    title: "Adding a battery to an existing solar system",
    url: "https://example.com/guides/add-battery-existing-solar",
    content: `An AC-coupled battery can usually be added to an existing solar installation without changing the inverter. It charges from surplus solar via a separate battery inverter and can also charge from the grid on a cheap overnight tariff.
A DC-coupled battery requires a hybrid inverter. If your existing inverter is a standard string inverter, adding a DC battery usually means replacing it.
Before adding a battery, check the existing inverter's age, warranty and export limitation settings. The installer should confirm the system can accommodate the extra capacity and that the consumer unit and metering are suitable.
Adding a battery may affect your SEG agreement or require notification to your distribution network operator. Ask your installer to confirm.`,
  },
  {
    title: "Monitoring app offline: inverter and battery connectivity checks",
    url: "https://example.com/guides/monitoring-offline",
    content: `If a monitoring app shows "device offline" or "no data", first check whether the property's internet connection is working and whether the inverter or battery's Wi-Fi/LAN module has power.
Common causes include a changed home Wi-Fi password, a router that has been replaced, a weak signal at the plant room, a tripped breaker on the comms supply, or a firmware update that requires a manual restart.
Do not open the inverter or battery enclosure; DC conductors remain live in daylight. Record the fault code, serial number and the time the system went offline, then contact the installer or manufacturer support with those details.
If the system is still generating but only the app is offline, the issue is usually communications rather than the solar system itself. If generation has also stopped, treat it as an inverter fault and raise a warranty claim in writing.`,
  },
  {
    title: "Choosing a solar installer and protecting your warranty",
    url: "https://example.com/guides/choosing-an-installer",
    content: `Choose an MCS-certified installer and check membership of a consumer protection scheme such as RECC. Ask for the MCS certificate, the installer's company registration number, insurance details and two local references you can contact.
Obtain at least three written quotes and compare the exact panel, inverter and battery models, the mounting system, scaffolding, labour and commissioning — not just the headline price. A reputable installer surveys the property before asking for a significant deposit.
Warranty cover has two parts: product warranties from manufacturers and a workmanship warranty from the installer. Ask who administers each claim and what happens if the installer ceases trading. Keep the MCS certificate and commissioning documents.
If an installer goes bust, contact the manufacturer directly with proof of purchase and the MCS certificate. Consumer bodies may be able to advise on workmanship claims.`,
  },
];

export async function seedDemoWorkspace(projectId: string) {
  const db = getDb();
  const projectRows = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!projectRows[0]) throw new Error("Project not found");
  await db.update(projects).set({ isDemo: true }).where(eq(projects.id, projectId));

  // Sources (idempotent by name, so repeated seeding never duplicates them).
  const sourceDefs = [
    {
      type: "rss" as const,
      name: "Solar Power Portal (demo)",
      url: "https://www.solarpowerportal.co.uk/rss",
      config: {},
      statusDetail: "Demo source — sample items are seeded, not fetched.",
      compliance: "Public RSS feed.",
    },
    {
      type: "reddit" as const,
      name: "r/solarUK (demo)",
      url: "https://www.reddit.com/r/solarUK/",
      config: { subreddit: "solarUK" },
      statusDetail: "Sample discussions seeded. Set Reddit OAuth credentials for live collection.",
      compliance: "Reddit official API only; commercial use requires Reddit approval.",
    },
    {
      type: "import" as const,
      name: "Sample community export (demo)",
      url: null,
      config: {},
      statusDetail: "Demo import source.",
      compliance: "Seeded sample data for demonstration.",
    },
  ];
  const sourceRows: { id: string; type: string }[] = [];
  for (const def of sourceDefs) {
    const existing = await db
      .select({ id: sources.id, type: sources.type })
      .from(sources)
      .where(and(eq(sources.projectId, projectId), eq(sources.name, def.name)))
      .limit(1);
    if (existing[0]) {
      sourceRows.push(existing[0]);
      continue;
    }
    const inserted = await db
      .insert(sources)
      .values({
        projectId,
        type: def.type,
        name: def.name,
        url: def.url,
        config: def.config,
        keywords: [],
        status: def.type === "reddit" ? "needs_credentials" : "connected",
        statusDetail: def.statusDetail,
        compliance: def.compliance,
      })
      .returning({ id: sources.id, type: sources.type });
    sourceRows.push(inserted[0]);
  }

  const redditSource = sourceRows.find((s) => s.type === "reddit")!;
  const importSource = sourceRows.find((s) => s.type === "import")!;

  // Competitors (idempotent by name)
  const competitorDefs = [
    { name: "GivEnergy", aliases: ["GivEnergy All in One"], website: "https://givenergy.co.uk" },
    { name: "Tesla", aliases: ["Powerwall", "Tesla Powerwall"], website: "https://tesla.com" },
    { name: "SolarEdge", aliases: [], website: "https://solaredge.com" },
    { name: "Fox ESS", aliases: ["FoxESS"], website: "https://foxess.com" },
    { name: "British Gas", aliases: ["British Gas Solar"], website: "https://britishgas.co.uk" },
    { name: "Sunsynk", aliases: [], website: "https://sunsynk.com" },
  ];
  for (const def of competitorDefs) {
    const existing = await db
      .select({ id: competitors.id })
      .from(competitors)
      .where(and(eq(competitors.projectId, projectId), eq(competitors.name, def.name)))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(competitors).values({ ...def, projectId });
    }
  }

  // Knowledge base
  for (const doc of KNOWLEDGE) {
    const existing = await db
      .select({ id: knowledgeDocuments.id })
      .from(knowledgeDocuments)
      .where(
        and(
          eq(knowledgeDocuments.projectId, projectId),
          eq(knowledgeDocuments.title, doc.title),
        ),
      )
      .limit(1);
    if (existing.length > 0) continue;
    const inserted = await db
      .insert(knowledgeDocuments)
      .values({
        projectId,
        title: doc.title,
        sourceType: "manual",
        url: doc.url,
        content: doc.content,
        status: "pending",
      })
      .returning({ id: knowledgeDocuments.id });
    await indexDocument(inserted[0].id);
  }

  // Discussions
  let created = 0;
  for (let i = 0; i < DEMO_DISCUSSIONS.length; i++) {
    const d = DEMO_DISCUSSIONS[i];
    const externalId = `demo-${i + 1}`;
    const exists = await db
      .select({ id: discussions.id })
      .from(discussions)
      .where(and(eq(discussions.projectId, projectId), eq(discussions.externalId, externalId)))
      .limit(1);
    if (exists.length > 0) continue;
    const publishedAt = new Date(Date.now() - d.daysAgo * 24 * 60 * 60 * 1000);
    const inserted = await db
      .insert(discussions)
      .values({
        projectId,
        sourceId: i % 3 === 0 ? redditSource.id : importSource.id,
        externalId,
        url: `https://www.reddit.com/r/solarUK/comments/demo${i + 1}/`,
        title: d.title,
        body: d.body,
        author: d.author,
        community: d.community,
        publishedAt,
        fetchedAt: publishedAt,
        contentHash: sha256(`${d.title}\n${d.body}`),
        raw: { demo: true },
      })
      .returning({ id: discussions.id });
    const discussionId = inserted[0].id;
    if (d.comments?.length) {
      await db.insert(comments).values(
        d.comments.map((body, ci) => ({
          discussionId,
          projectId,
          externalId: `demo-${i + 1}-c${ci + 1}`,
          body,
          author: `commenter_${i < 9 ? "0" + (i + 1) : i + 1}_${ci + 1}`,
          publishedAt: new Date(publishedAt.getTime() + (ci + 1) * 3600_000),
        })),
      );
    }
    await processDiscussion(discussionId, { forceHeuristic: true });
    created++;
  }

  await generateReport(projectId, "daily", true, { preferTemplate: true });
  await generateReport(projectId, "weekly", true, { preferTemplate: true });
  await generateReport(projectId, "monthly", true, { preferTemplate: true });

  return {
    discussions: created,
    sources: sourceRows.length,
    knowledgeDocuments: KNOWLEDGE.length,
    competitors: 6,
  };
}
