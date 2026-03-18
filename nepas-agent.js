const fs = require("fs");
const path = require("path");

const DEFAULT_AGENT_DOCS_DIR = "agent_docs";

function nowIso() {
  return new Date().toISOString();
}

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((part) => part && part.length > 1);
}

function unique(list) {
  return Array.from(new Set(list));
}

function loadApprovedDocuments(rootDir) {
  const docsDir = path.join(rootDir, DEFAULT_AGENT_DOCS_DIR);
  if (!fs.existsSync(docsDir)) {
    return [];
  }
  const files = fs.readdirSync(docsDir)
    .filter((name) => /\.(txt|md|json)$/i.test(name))
    .sort((a, b) => a.localeCompare(b));

  return files.map((name) => {
    const fullPath = path.join(docsDir, name);
    const raw = fs.readFileSync(fullPath, "utf8");
    return {
      id: name.replace(/\.[^.]+$/, ""),
      name,
      path: fullPath,
      text: raw,
      tokens: unique(tokenize(raw))
    };
  });
}

function countOverlap(queryTokens, docTokens) {
  if (!queryTokens.length || !docTokens.length) return 0;
  const set = new Set(docTokens);
  return queryTokens.reduce((sum, token) => sum + (set.has(token) ? 1 : 0), 0);
}

function retrieveKnowledge(message, docs) {
  const queryTokens = unique(tokenize(message));
  const ranked = (docs || [])
    .map((doc) => ({ doc, score: countOverlap(queryTokens, doc.tokens) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (ranked.length === 0) {
    return {
      found: false,
      answer: "I could not find an approved NEPAS source for that question. Upload or place the relevant MOU, ODPC guidance, or NEPAS protocol into the approved agent documents folder first.",
      citations: []
    };
  }

  const excerpts = ranked.map(({ doc }) => {
    const lines = String(doc.text || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 6);
    return {
      id: doc.id,
      source: doc.name,
      excerpt: lines.join(" ")
    };
  });

  const answer = excerpts
    .map((item) => `${item.excerpt}`)
    .join("\n\n");

  return {
    found: true,
    answer,
    citations: excerpts.map((item) => item.source)
  };
}

function normalizeCounty(county) {
  const raw = String(county || "").trim();
  if (!raw) return "";
  const key = raw.toLowerCase().replace(/county/g, "").trim();
  const map = {
    "busia": "Busia County",
    "bungoma": "Bungoma County",
    "transnzoia": "Transnzoia County",
    "trans nzoia": "Transnzoia County",
    "kakamega": "Kakamega County",
    "nandi": "Nandi County",
    "kisii": "Kisii County",
    "migori": "Migori County",
    "kericho": "Kericho County",
    "bomet": "Bomet County",
    "nakuru": "Nakuru County",
    "muranga": "Muranga County",
    "murang'a": "Muranga County",
    "kiambu": "Kiambu County",
    "nairobi": "Nairobi County",
    "kajiado": "Kajiado County",
    "machakos": "Machakos County",
    "kitui": "Kitui County",
    "makueni": "Makueni County",
    "taita taveta": "Taita Taveta County",
    "kwale": "Kwale County",
    "kilifi": "Kilifi County"
  };
  return map[key] || raw;
}

function monthRangeFromMessage(message, now) {
  const text = String(message || "").toLowerCase();
  const current = new Date(now || Date.now());
  let year = current.getFullYear();
  let monthIndex = current.getMonth();

  if (text.includes("last month") || text.includes("previous month")) {
    monthIndex -= 1;
    if (monthIndex < 0) {
      monthIndex = 11;
      year -= 1;
    }
  }

  const monthNames = [
    "january", "february", "march", "april", "may", "june",
    "july", "august", "september", "october", "november", "december"
  ];
  monthNames.forEach((name, idx) => {
    if (text.includes(name)) {
      monthIndex = idx;
    }
  });

  const start = new Date(Date.UTC(year, monthIndex, 1, 0, 0, 0, 0));
  const end = new Date(Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0));
  return { start, end };
}

function detectCountyFromMessage(message) {
  const text = String(message || "").toLowerCase();
  const counties = [
    "Busia County", "Bungoma County", "Transnzoia County", "Kakamega County", "Nandi County",
    "Kisii County", "Migori County", "Kericho County", "Bomet County", "Nakuru County",
    "Muranga County", "Kiambu County", "Nairobi County", "Kajiado County", "Machakos County",
    "Kitui County", "Makueni County", "Taita Taveta County", "Kwale County", "Kilifi County"
  ];
  const found = counties.find((county) => text.includes(county.toLowerCase().replace(" county", "")) || text.includes(county.toLowerCase()));
  return found || "";
}

function getSharedCollection(shared, key) {
  return Array.isArray(shared && shared[key]) ? shared[key] : [];
}

function normalizeTrainingAudienceKey(raw) {
  const value = String(raw || "").trim();
  if (!value) return "all-staff";
  const lowered = value.toLowerCase();
  if (lowered.startsWith("county:")) {
    return `county:${normalizeCounty(value.split(":").slice(1).join(":").trim())}`;
  }
  if (lowered.startsWith("department:")) {
    return `department:${value.split(":").slice(1).join(":").trim()}`;
  }
  if (lowered.startsWith("identifier:")) {
    return `identifier:${value.split(":").slice(1).join(":").trim()}`;
  }
  const map = {
    "all staff": "all-staff",
    "core team": "core-team",
    "super admin only (maxwel & steve wafula)": "super-admin-only",
    "assessment officers": "assessment-officers",
    "cluster supervisors": "cluster-supervisors",
    "referral team": "referral-team",
    "referral officers": "referral-team",
    "caregiver support team": "caregiver-team"
  };
  return map[lowered] || "all-staff";
}

function isUserInTrainingAudience(user, audienceKey) {
  if (!user) return false;
  const key = normalizeTrainingAudienceKey(audienceKey);
  const username = String(user.username || "").trim().toLowerCase();
  const county = normalizeCounty(String(user.county || "").trim());

  if (key === "all-staff") return true;
  if (key === "core-team") return String(user.role || "").trim() === "Core Team";
  if (key === "super-admin-only") return ["maxwel.papai", "steve.wafula"].includes(username);
  if (key === "assessment-officers") return String(user.role || "").trim() === "Assessment Officer";
  if (key === "cluster-supervisors") return String(user.role || "").trim() === "Cluster Supervisor";
  if (key === "referral-team") return ["Core Team", "Referral Officer"].includes(String(user.role || "").trim()) || ["caleb.barasa", "musa.lepose", "dominic.koech"].includes(username);
  if (key === "caregiver-team") return ["Core Team", "Super Admin"].includes(String(user.role || "").trim()) || username === "scovia.ngecho";
  if (key.startsWith("county:")) return county === normalizeCounty(key.slice(7));
  if (key.startsWith("department:")) return String(user.department || "").trim() === key.slice(11) || String(user.role || "").trim() === key.slice(11);
  if (key.startsWith("identifier:")) return String(user.trainingIdentifier || "").trim() === key.slice(11);
  return true;
}

function canUserSeeTrainingAudience(user, audienceKey, createdByUsername = "") {
  if (!user) return false;
  const username = String(user.username || "").trim().toLowerCase();
  if (username && username === String(createdByUsername || "").trim().toLowerCase()) return true;
  if (["maxwel.papai", "steve.wafula", "susannah.leppanen"].includes(username)) return true;
  return isUserInTrainingAudience(user, audienceKey);
}

function queryTrainingResources(message, shared, user) {
  const text = String(message || "").toLowerCase();
  const materials = getSharedCollection(shared, "trainingMaterials")
    .filter((item) => canUserSeeTrainingAudience(user, item.audienceKey || item.audience, item.byUsername || item.createdByUsername || ""))
    .sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
  const updates = getSharedCollection(shared, "trainingUpdates")
    .filter((item) => canUserSeeTrainingAudience(user, item.audienceKey || item.audience, item.byUsername || item.createdByUsername || ""))
    .sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")));
  const trainings = getSharedCollection(shared, "trainings")
    .slice()
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  const asksMaterials = /(learning material|training material|audio material|material uploaded|materials uploaded|uploaded material|uploaded learning|uploaded audio)/.test(text);
  const asksUpdates = /(training update|training updates|any update|updates uploaded|posted update)/.test(text);
  const asksSessions = /(training session|training sessions|ongoing training|upcoming training)/.test(text);

  if (asksMaterials) {
    const wantsAudio = /audio|mp3/.test(text);
    const filtered = wantsAudio ? materials.filter((item) => item.materialType === "audio") : materials;
    if (filtered.length === 0) {
      return {
        answer: wantsAudio ? "No active MP3 audio training material is currently visible to you." : "No active learning material is currently visible to you.",
        citations: ["shared-state.trainingMaterials"]
      };
    }
    const lines = filtered.slice(0, 5).map((item) => {
      const type = item.materialType === "audio" ? "Audio (MP3)" : "PDF";
      return `- ${item.title} | ${type} | ${String(item.ts || "").replace("T", " ").slice(0, 16)}`;
    });
    return {
      answer: `Visible learning materials:\n${lines.join("\n")}`,
      citations: ["shared-state.trainingMaterials"]
    };
  }

  if (asksUpdates) {
    if (updates.length === 0) {
      return {
        answer: "No training updates are currently visible to you.",
        citations: ["shared-state.trainingUpdates"]
      };
    }
    const lines = updates.slice(0, 5).map((item) => `- ${item.message} | ${String(item.ts || "").replace("T", " ").slice(0, 16)}`);
    return {
      answer: `Recent training updates:\n${lines.join("\n")}`,
      citations: ["shared-state.trainingUpdates"]
    };
  }

  if (asksSessions) {
    const ongoing = trainings.filter((item) => String(item.status || "") === "Ongoing").length;
    const upcoming = trainings.filter((item) => String(item.status || "") === "Upcoming").length;
    return {
      answer: `Training status summary: ${ongoing} ongoing and ${upcoming} upcoming session(s).`,
      citations: ["shared-state.trainings"]
    };
  }

  return {
    answer: "I could not find a direct training resource answer for that question.",
    citations: ["shared-state.trainingMaterials", "shared-state.trainingUpdates", "shared-state.trainings"]
  };
}

function isHighRiskCase(caseRecord) {
  if (!caseRecord) return false;
  if (caseRecord.triage && typeof caseRecord.triage === "object") {
    return !!caseRecord.triage.highRisk;
  }
  const severity = String(caseRecord.severity || "").toLowerCase();
  const overall = String(caseRecord?.assessmentInas?.fields?.inas_j_overall_risk || "").toLowerCase();
  const total = Number(caseRecord?.assessmentInas?.fields?.inas_i_total || 0);
  return severity === "severe" || overall === "high" || (Number.isFinite(total) && total >= 46);
}

function getHeartbeatLastSeenMs(hb) {
  const t1 = new Date(String(hb?.lastSyncAt || "")).getTime();
  const t2 = new Date(String(hb?.lastLoginAt || "")).getTime();
  const t3 = new Date(String(hb?.lastSeenAt || "")).getTime();
  return Math.max(Number.isFinite(t1) ? t1 : 0, Number.isFinite(t2) ? t2 : 0, Number.isFinite(t3) ? t3 : 0);
}

function countAssessmentsBetween(cases, startMs, endMs) {
  return (cases || []).filter((c) => {
    const t = new Date(String(c?.assessedAt || c?.updatedAt || "")).getTime();
    return Number.isFinite(t) && t >= startMs && t < endMs && Number.isFinite(Number(c?.score));
  }).length;
}

function getCurrentIsoWeekStart(date) {
  const dt = date instanceof Date ? new Date(date.getTime()) : new Date();
  const day = dt.getDay();
  const diff = (day + 6) % 7;
  dt.setDate(dt.getDate() - diff);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function estimateSharedStateBytes(shared) {
  try {
    return Buffer.byteLength(JSON.stringify(shared || {}), "utf8");
  } catch (_) {
    return 0;
  }
}

function computeAssessmentKitForecast(shared) {
  const settings = shared && shared.settings ? shared.settings : {};
  const logistics = settings.logistics || {};
  const stockMap = logistics.assessmentKitStock || {};
  const counties = unique(getSharedCollection(shared, "cases").map((c) => normalizeCounty(c.county)).filter(Boolean));
  const now = Date.now();
  const sinceMs = now - 30 * 24 * 60 * 60 * 1000;
  return counties.map((county) => {
    const stock = Math.max(0, Number(stockMap[county] ?? 25));
    const assessed = getSharedCollection(shared, "cases").filter((c) => normalizeCounty(c.county) === county).filter((c) => {
      const t = new Date(String(c?.assessedAt || c?.updatedAt || "")).getTime();
      return Number.isFinite(t) && t >= sinceMs && t <= now && Number.isFinite(Number(c?.score));
    }).length;
    const ratePerDay = assessed / 30;
    const daysRemaining = ratePerDay > 0 ? stock / ratePerDay : Infinity;
    return { county, stock, assessedLast30d: assessed, ratePerDay, daysRemaining };
  }).sort((a, b) => a.daysRemaining - b.daysRemaining);
}

function queryCountyMonitoring(message, shared) {
  const text = String(message || "").toLowerCase();
  const staleMs = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const heartbeats = getSharedCollection(shared, "deviceHeartbeats");
  const stale = heartbeats.filter((hb) => {
    const lastSeen = getHeartbeatLastSeenMs(hb);
    return lastSeen && (now - lastSeen >= staleMs);
  });
  const byCounty = new Map();
  stale.forEach((hb) => {
    const county = normalizeCounty(String(hb.county || "Unassigned"));
    const row = byCounty.get(county) || [];
    row.push(hb);
    byCounty.set(county, row);
  });

  const asksSync = /(sync|database|cloud|stale county|not synced|data flow)/.test(text);
  const asksTrainingCompletion = /(audio training|completed audio|training completion|not yet completed|reminder link)/.test(text);
  const asksStorage = /(storage|spark limit|1gb|cloud usage|infrastructure health)/.test(text);
  const asksKits = /(assessment kits|restock|warehouse|resource allocation|run out)/.test(text);

  if (asksSync) {
    if (stale.length === 0) {
      return { answer: "All monitored counties have synced within the last 24 hours.", citations: ["shared-state.deviceHeartbeats"] };
    }
    const lines = Array.from(byCounty.entries()).map(([county, rows]) => {
      const latest = rows.sort((a, b) => getHeartbeatLastSeenMs(a) - getHeartbeatLastSeenMs(b))[0];
      return `- ${county}: ${rows.length} stale device(s), latest recorded activity ${String(latest?.lastSeenAt || latest?.lastSyncAt || latest?.lastLoginAt || "").replace("T", " ").slice(0, 16)}`;
    });
    return { answer: `Counties with sync issues over 24 hours:\n${lines.join("\n")}`, citations: ["shared-state.deviceHeartbeats"] };
  }

  if (asksTrainingCompletion) {
    const materials = getSharedCollection(shared, "trainingMaterials").filter((item) => item.materialType === "audio");
    const completions = getSharedCollection(shared, "trainingCompletions");
    const users = getSharedCollection(shared, "users");
    if (materials.length === 0) {
      return { answer: "No audio training materials are currently active, so there are no pending completion reminders.", citations: ["shared-state.trainingMaterials"] };
    }
    const latest = materials.sort((a, b) => String(b.ts || "").localeCompare(String(a.ts || "")))[0];
    const incomplete = users.filter((user) => user && user.active !== false && isUserInTrainingAudience(user, latest.audienceKey || latest.audience)).filter((user) => {
      const username = String(user.username || "").trim().toLowerCase();
      return !completions.some((entry) => String(entry.materialId || "") === String(latest.id || "") && String(entry.username || "").trim().toLowerCase() === username);
    });
    if (incomplete.length === 0) {
      return { answer: `All users in the target audience have completed the latest audio training material "${latest.title}".`, citations: ["shared-state.trainingMaterials", "shared-state.trainingCompletions"] };
    }
    return {
      answer: `Staff still pending completion for "${latest.title}":\n${incomplete.slice(0, 20).map((user) => `- ${user.name} (${user.username})`).join("\n")}`,
      citations: ["shared-state.trainingMaterials", "shared-state.trainingCompletions", "shared-state.users"]
    };
  }

  if (asksStorage) {
    const logistics = shared?.settings?.logistics || {};
    const limitMb = Number(logistics.storageLimitMb || 1024);
    const usedBytes = estimateSharedStateBytes(shared);
    const usedMb = usedBytes / (1024 * 1024);
    const pct = limitMb > 0 ? (usedMb / limitMb) * 100 : 0;
    return {
      answer: `Infrastructure health: estimated shared-state usage is ${usedMb.toFixed(2)} MB out of ${limitMb} MB (${pct.toFixed(1)}%).`,
      citations: ["shared-state", "shared-state.settings"]
    };
  }

  if (asksKits) {
    const rows = computeAssessmentKitForecast(shared).filter((row) => Number.isFinite(row.daysRemaining) && row.daysRemaining !== Infinity).slice(0, 10);
    if (rows.length === 0) {
      return { answer: "No county currently shows active assessment-kit depletion risk based on the recorded assessment rate.", citations: ["shared-state.cases", "shared-state.settings"] };
    }
    return {
      answer: `Assessment kit forecast:\n${rows.map((row) => `- ${row.county}: stock ${row.stock}, rate ${row.ratePerDay.toFixed(2)}/day, about ${Math.max(0, Math.round(row.daysRemaining))} day(s) remaining`).join("\n")}`,
      citations: ["shared-state.cases", "shared-state.settings"]
    };
  }

  return {
    answer: "Monitoring functions available: county sync status, audio training completion, storage health, and assessment kit forecasting.",
    citations: ["shared-state.deviceHeartbeats", "shared-state.trainingMaterials", "shared-state.trainingCompletions", "shared-state.settings"]
  };
}

function queryComplianceSummary(message, shared) {
  const audit = auditSharedState(shared);
  const highRiskCases = getSharedCollection(shared, "cases")
    .filter((item) => isHighRiskCase(item))
    .sort((a, b) => String(b.assessedAt || b.updatedAt || "").localeCompare(String(a.assessedAt || a.updatedAt || "")))
    .slice(0, 10);
  const lines = [];
  if (audit.findings.length > 0) {
    lines.push(`Compliance findings: ${audit.findings.length}`);
    audit.findings.slice(0, 12).forEach((item) => {
      lines.push(`- ${item.collection}/${item.recordId || item.caseId || "record"}: ${item.message}`);
    });
  } else {
    lines.push("Compliance findings: none detected in the latest scan.");
  }
  if (highRiskCases.length > 0) {
    lines.push("", "High-Risk review queue:");
    highRiskCases.forEach((item) => {
      const officer = item.assessedByName || item.createdByName || item.assessedByUsername || item.createdByUsername || "Unassigned";
      lines.push(`- ${item.caseId} | ${normalizeCounty(item.county)} | ${officer}`);
    });
  }
  return {
    answer: lines.join("\n"),
    citations: ["shared-state.cases", "shared-state narrative fields"]
  };
}

function queryWeeklyPilotSnapshot(shared) {
  const cases = getSharedCollection(shared, "cases");
  const currentWeekStart = getCurrentIsoWeekStart(new Date());
  const currentWeekStartMs = currentWeekStart.getTime();
  const nextWeekStartMs = currentWeekStartMs + 7 * 24 * 60 * 60 * 1000;
  const lastWeekStartMs = currentWeekStartMs - 7 * 24 * 60 * 60 * 1000;
  const thisWeek = countAssessmentsBetween(cases, currentWeekStartMs, nextWeekStartMs);
  const lastWeek = countAssessmentsBetween(cases, lastWeekStartMs, currentWeekStartMs);
  const delta = thisWeek - lastWeek;
  return {
    answer:
      `Weekly Pilot Snapshot:\n` +
      `- Assessments this week: ${thisWeek}\n` +
      `- Assessments last week: ${lastWeek}\n` +
      `- Difference: ${delta >= 0 ? "+" : ""}${delta}\n` +
      `- Interpretation: ${delta > 0 ? "assessment throughput increased" : delta < 0 ? "assessment throughput decreased" : "assessment throughput is unchanged"} compared with last week.`,
    citations: ["shared-state.cases"]
  };
}

function draftCountyDirectorLetter(message, shared) {
  const county = detectCountyFromMessage(message);
  if (!county) {
    return {
      answer: "Specify the county for the formal correspondence request, for example: Draft a letter to the Machakos County Director of Health.",
      citations: ["shared-state.cases"]
    };
  }
  const cases = getSharedCollection(shared, "cases").filter((item) => normalizeCounty(item.county) === county);
  const assessed = cases.filter((item) => Number.isFinite(Number(item.score)));
  const highRisk = assessed.filter((item) => isHighRiskCase(item));
  const referred = cases.filter((item) => String(item.referralFacility || "").trim());
  const body = [
    `Subject: NEPAS Pilot Update for ${county}`,
    "",
    `Dear County Director of Health,`,
    "",
    `Please receive this formal update on the NEPAS pilot activities in ${county}.`,
    `To date, ${cases.length} case(s) have been registered, ${assessed.length} assessment(s) have been completed, and ${highRisk.length} High-Risk case(s) have been flagged for prioritized follow-through.`,
    `${referred.length} referral pathway entry/entries have been documented within the current data set.`,
    "",
    `We remain committed to strengthening early neurodevelopmental identification, referral completion, and county-level service coordination under the pilot framework.`,
    "",
    `Yours faithfully,`,
    `NEPAS Program Secretariat`
  ].join("\n");
  return { answer: body, citations: ["shared-state.cases", "approved-agent-rules"] };
}

function queryPilotProgress(message, shared) {
  const cases = getSharedCollection(shared, "cases");
  const trainings = getSharedCollection(shared, "trainings");
  const reports = getSharedCollection(shared, "staffReports");
  const county = detectCountyFromMessage(message);
  const { start, end } = monthRangeFromMessage(message, Date.now());
  const startMs = start.getTime();
  const endMs = end.getTime();

  const filteredCases = cases.filter((item) => {
    const countyOk = county ? normalizeCounty(item.county) === county : true;
    const ts = new Date(String(item.registeredAt || item.createdAt || "")).getTime();
    return countyOk && Number.isFinite(ts) && ts >= startMs && ts < endMs;
  });

  const assessed = filteredCases.filter((item) => Number.isFinite(Number(item.score)));
  const highRisk = assessed.filter((item) => isHighRiskCase(item));
  const referred = filteredCases.filter((item) => String(item.referralFacility || "").trim());
  const arrived = filteredCases.filter((item) => String(item.arrivedAt || "").trim());
  const followed = filteredCases.filter((item) => Array.isArray(item.followups) && item.followups.length > 0);

  const trainingCount = trainings.filter((item) => {
    const countyOk = county ? String(item.location || "").toLowerCase().includes(county.toLowerCase().replace(" county", "")) : true;
    const ts = new Date(String(item.date || item.createdAt || "")).getTime();
    return countyOk && Number.isFinite(ts) && ts >= startMs && ts < endMs;
  }).length;

  const reportCount = reports.filter((item) => {
    const countyOk = county ? normalizeCounty(item.countyOrigin || "") === county : true;
    const ts = new Date(String(item.submittedAt || item.updatedAt || "")).getTime();
    return countyOk && Number.isFinite(ts) && ts >= startMs && ts < endMs;
  }).length;

  const monthLabel = start.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const scope = county || "the 19-county pilot";
  const answer =
    `NEPAS pilot progress summary for ${scope} during ${monthLabel}:\n` +
    `- Enrolled cases: ${filteredCases.length}\n` +
    `- Assessments completed: ${assessed.length}\n` +
    `- High-Risk cases flagged: ${highRisk.length}\n` +
    `- Referrals documented: ${referred.length}\n` +
    `- Hospital arrivals documented: ${arrived.length}\n` +
    `- Cases with follow-up activity: ${followed.length}\n` +
    `- Training sessions logged: ${trainingCount}\n` +
    `- Reports submitted: ${reportCount}\n\n` +
    `Professional summary draft:\n` +
    `During ${monthLabel}, ${scope} recorded ${filteredCases.length} enrolled cases within the NEPAS pilot. ${assessed.length} cases progressed to assessment, with ${highRisk.length} classified as High-Risk and prioritized for clinical follow-through. ${referred.length} referrals were documented, and ${arrived.length} hospital arrivals were confirmed. Follow-up activity was recorded for ${followed.length} cases. Operationally, ${trainingCount} training session(s) and ${reportCount} report submission(s) were logged during the same period.`;

  return {
    answer,
    citations: ["shared-state.cases", "shared-state.trainings", "shared-state.staffReports"]
  };
}

function scanTextForSensitiveData(text, shared) {
  const findings = [];
  const value = String(text || "");
  if (!value.trim()) return findings;

  const phonePattern = /(?:\+?\d[\d\s-]{7,}\d)/g;
  if (phonePattern.test(value)) {
    findings.push({ severity: "high", code: "phone_exposed", message: "Possible telephone number found in free-text field." });
  }

  const cases = getSharedCollection(shared, "cases");
  const names = unique(
    cases
      .map((item) => String(item.clientName || "").trim())
      .filter((name) => name && name.length >= 4)
  );
  names.forEach((name) => {
    if (value.toLowerCase().includes(name.toLowerCase())) {
      findings.push({ severity: "high", code: "client_name_exposed", message: `Possible client name exposed in free-text field: "${name}".` });
    }
  });

  return findings;
}

function auditSharedState(shared) {
  const findings = [];
  const reportCollections = [
    { key: "staffReports", fields: ["title", "details"] },
    { key: "assignmentSubmissions", fields: ["title", "details", "notes"] },
    { key: "trainingSubmissions", fields: ["title", "details", "notes"] },
    { key: "trainingUpdates", fields: ["message"] }
  ];

  reportCollections.forEach((collection) => {
    const items = getSharedCollection(shared, collection.key);
    items.forEach((item) => {
      collection.fields.forEach((field) => {
        scanTextForSensitiveData(item && item[field], shared).forEach((finding) => {
          findings.push({
            ...finding,
            collection: collection.key,
            recordId: String(item && item.id || ""),
            field
          });
        });
      });
    });
  });

  const cases = getSharedCollection(shared, "cases");
  cases.forEach((item) => {
    const caseId = String(item && item.caseId || "");
    const clientName = String(item && item.clientName || "").trim();
    const caregiver = String(item && item.caregiver || "").trim();
    const protectedNames = [clientName, caregiver].filter((name) => name && name.length >= 4);
    const noteSources = [
      { field: "notes", value: item && item.notes },
      ...((item && Array.isArray(item.interventions) ? item.interventions : []).map((entry, idx) => ({ field: `interventions[${idx}].notes`, value: entry && entry.notes }))),
      ...((item && Array.isArray(item.followups) ? item.followups : []).map((entry, idx) => ({ field: `followups[${idx}].notes`, value: entry && entry.notes }))),
      ...((item && Array.isArray(item.support) ? item.support : []).map((entry, idx) => ({ field: `support[${idx}].notes`, value: entry && entry.notes })))
    ];
    noteSources.forEach((source) => {
      const value = String(source.value || "");
      if (!value.trim()) return;
      protectedNames.forEach((name) => {
        if (value.toLowerCase().includes(name.toLowerCase())) {
          findings.push({
            severity: "high",
            code: "case_name_exposed",
            message: `Protected name detected in ${source.field}; redact and use the masked case ID instead.`,
            collection: "cases",
            recordId: caseId,
            field: source.field
          });
        }
      });
    });

    const age = Number(item && item.age);
    if (Number.isFinite(age) && (age < 0 || age > 18)) {
      findings.push({
        severity: "high",
        code: "impossible_age",
        message: `Recorded age ${age} is outside the expected child range. Verify date of birth before submission.`,
        collection: "cases",
        recordId: caseId,
        field: "age"
      });
    }
  });

  return {
    blocked: findings.some((item) => item.severity === "high"),
    findings
  };
}

function nextWeekday(baseDate, weekday) {
  const result = new Date(baseDate.getTime());
  const current = result.getDay();
  let delta = (weekday - current + 7) % 7;
  if (delta === 0) delta = 7;
  result.setDate(result.getDate() + delta);
  return result;
}

function inferTrainingRequest(message) {
  const text = String(message || "").toLowerCase();
  const locationMatch = text.match(/in ([a-z\s]+?)(?: next | on |$)/i);
  const location = locationMatch ? locationMatch[1].trim().replace(/\b\w/g, (c) => c.toUpperCase()) : "TBD Location";
  const audienceMatch = text.match(/for (?:the )?([a-z\s]+?)(?: in | next | on |$)/i);
  const audience = audienceMatch ? audienceMatch[1].trim().replace(/\b\w/g, (c) => c.toUpperCase()) : "Staff";

  const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  let date = nextWeekday(new Date(), 2);
  weekdays.forEach((day, idx) => {
    if (text.includes(`next ${day}`) || text.includes(`on ${day}`)) {
      date = nextWeekday(new Date(), idx);
    }
  });

  return {
    title: `Agent Scheduled Training - ${location}`,
    date: date.toISOString().slice(0, 10),
    location,
    audience,
    trainer: "Pending confirmation",
    status: "Upcoming"
  };
}

async function maybePostWorkflowWebhook(payload) {
  const url = String(process.env.NEPAS_AGENT_WORKFLOW_WEBHOOK || "").trim();
  if (!url || typeof fetch !== "function") {
    return { delivered: false, mode: "stub" };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return { delivered: res.ok, mode: "webhook", status: res.status };
  } catch (error) {
    return { delivered: false, mode: "webhook", error: String(error && error.message || error) };
  }
}

async function scheduleTrainingWorkflow(message, shared, user) {
  if (!Array.isArray(shared.trainings)) {
    shared.trainings = [];
  }
  if (!Array.isArray(shared.activity)) {
    shared.activity = [];
  }
  const plan = inferTrainingRequest(message);
  const training = {
    id: `TRN-AG-${Date.now()}`,
    title: plan.title,
    date: plan.date,
    location: plan.location,
    audience: plan.audience,
    trainer: plan.trainer,
    status: plan.status,
    by: String(user && user.name || "NEPAS Agent"),
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  shared.trainings.push(training);
  shared.activity.push({
    ts: nowIso(),
    caseId: "TRAINING",
    action: `Agent scheduled training: ${training.title} on ${training.date} at ${training.location}`,
    user: "NEPAS Agent",
    location: training.location
  });

  const webhook = await maybePostWorkflowWebhook({
    type: "training_schedule",
    training,
    requestedBy: {
      username: String(user && user.username || ""),
      name: String(user && user.name || "")
    }
  });

  return {
    changed: true,
    answer:
      `Training workflow completed.\n` +
      `- Title: ${training.title}\n` +
      `- Date: ${training.date}\n` +
      `- Location: ${training.location}\n` +
      `- Audience: ${training.audience}\n` +
      `- Trainer: ${training.trainer}\n` +
      `- Calendar/Webhook status: ${webhook.delivered ? "Delivered" : "Queued locally"}`
  };
}

function chooseTool(message) {
  const text = String(message || "").toLowerCase();
  if (/(learning material|training material|audio material|training update|training updates|material uploaded|materials uploaded|uploaded material|uploaded learning|uploaded audio|ongoing training|upcoming training|training session)/.test(text)) {
    return "training_resources";
  }
  if (/(sync|database|cloud usage|storage|spark limit|1gb|audio training completion|training completion|completed audio|assessment kits|restock|warehouse|resource allocation)/.test(text)) {
    return "operations_monitor";
  }
  if (/(privacy|odpc|pii|redaction|anomaly|impossible data|high-risk review queue|compliance)/.test(text)) {
    return "compliance_monitor";
  }
  if (/(weekly pilot snapshot|friday|briefing|director of health|formal letter|formal correspondence)/.test(text)) {
    return "executive_reporting";
  }
  if (/(summari|draft|enrollment|pilot progress|monthly|last month|report on)/.test(text)) {
    return "reporter";
  }
  if (/(compliance|audit|odpc|anonymi|security alert|mask the id|check this entry)/.test(text)) {
    return "auditor";
  }
  if (/(set up|setup|schedule|calendar|training session|webhook|zapier)/.test(text)) {
    return "workflow";
  }
  return "knowledge";
}

async function runAgent(params) {
  const message = String(params && params.message || "").trim();
  const shared = params && params.shared ? params.shared : {};
  const user = params && params.user ? params.user : null;
  const docs = params && params.docs ? params.docs : [];
  const trace = [];

  if (!message) {
    return {
      ok: false,
      answer: "No request was provided to the NEPAS agent.",
      citations: [],
      trace
    };
  }

  trace.push({ phase: "reason", detail: `Request received: ${message}` });
  const tool = chooseTool(message);
  trace.push({ phase: "act", detail: `Selected tool: ${tool}` });

  if (tool === "reporter") {
    const result = queryPilotProgress(message, shared);
    trace.push({ phase: "refine", detail: "Aggregated pilot metrics and drafted professional summary." });
    return { ok: true, ...result, trace, tool };
  }

  if (tool === "training_resources") {
    const result = queryTrainingResources(message, shared, user);
    trace.push({ phase: "refine", detail: "Answered directly from live training materials, updates, and sessions." });
    return { ok: true, ...result, trace, tool };
  }

  if (tool === "operations_monitor") {
    const result = queryCountyMonitoring(message, shared);
    trace.push({ phase: "refine", detail: "Reviewed sync health, training completion, storage, or resource forecasting from live shared state." });
    return { ok: true, ...result, trace, tool };
  }

  if (tool === "compliance_monitor") {
    const result = queryComplianceSummary(message, shared);
    trace.push({ phase: "refine", detail: "Audited privacy, anomaly, and high-risk review status from the current data." });
    return { ok: true, ...result, trace, tool };
  }

  if (tool === "executive_reporting") {
    const text = String(message || "").toLowerCase();
    const result = /director of health|formal letter|formal correspondence/.test(text)
      ? draftCountyDirectorLetter(message, shared)
      : queryWeeklyPilotSnapshot(shared);
    trace.push({ phase: "refine", detail: "Prepared executive reporting output from live pilot data." });
    return { ok: true, ...result, trace, tool };
  }

  if (tool === "auditor") {
    const result = auditSharedState(shared);
    const lines = result.findings.length === 0
      ? ["Compliance check complete. No anonymization or ODPC-related findings were detected in the scanned narrative fields."]
      : [
          `Compliance findings detected: ${result.findings.length}`,
          ...result.findings.slice(0, 12).map((item) => `- ${item.collection}/${item.recordId}/${item.field}: ${item.message}`)
        ];
    trace.push({ phase: "refine", detail: "Ran compliance scan against narrative fields before persistence." });
    return {
      ok: true,
      answer: lines.join("\n"),
      citations: ["approved-agent-rules", "shared-state narrative fields"],
      trace,
      tool,
      audit: result
    };
  }

  if (tool === "workflow") {
    const result = await scheduleTrainingWorkflow(message, shared, user);
    trace.push({ phase: "refine", detail: "Created workflow record and attempted outbound calendar/webhook delivery." });
    return {
      ok: true,
      answer: result.answer,
      citations: ["shared-state.trainings", "shared-state.activity"],
      trace,
      tool,
      changed: result.changed
    };
  }

  const result = retrieveKnowledge(message, docs);
  trace.push({ phase: "refine", detail: result.found ? "Answered from approved NEPAS knowledge sources." : "No approved source matched the question." });
  return {
    ok: true,
    answer: result.answer,
    citations: result.citations,
    trace,
    tool
  };
}

module.exports = {
  loadApprovedDocuments,
  retrieveKnowledge,
  auditSharedState,
  runAgent
};
