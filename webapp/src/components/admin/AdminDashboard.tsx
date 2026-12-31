"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getAccessToken } from "@/lib/apiAuth";
import { getCached, swrFetch } from "@/lib/clientCache";
import Icon from "@/components/Icon";
import OfferGrid, { type Offering } from "@/components/OfferGrid";
import StatValue from "@/components/StatValue";
import LiveMonitor from "@/components/admin/LiveMonitor";
import FlagsCard from "@/components/admin/FlagsCard";

type DashboardMetrics = {
  totalUsers: number;
  aiQueriesToday: number;
  dateUtc: string;
};

const QUICK_LINKS: Offering[] = [
  { href: "/CVBKadmin/users", label: "Users & Roles", note: "Add people or change a role", icon: "users", doodle: "clip" },
  { href: "/CVBKadmin/announcements", label: "Announcements", note: "Post updates for a class", icon: "megaphone", doodle: "wave" },
  { href: "/CVBKadmin/doubts", label: "Doubts & AI Audit", note: "Review doubts and AI chats", icon: "doubt", doodle: "pencil" },
];

const ADMIN_METRICS_CACHE_KEY = "admin:dashboard:metrics";

async function fetchAdminMetrics(): Promise<DashboardMetrics> {
  const token = await getAccessToken();
  const response = await fetch("/api/admin/dashboard", {
    cache: "no-store",
    credentials: "same-origin",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Error("The server returned an invalid dashboard response.");
  }

  if (!response.ok) {
    const message =
      result && typeof result === "object" && "error" in result &&
      typeof result.error === "string"
        ? result.error
        : "Could not load dashboard metrics.";
    throw new Error(message);
  }
  if (
    !result ||
    typeof result !== "object" ||
    !("totalUsers" in result) ||
    typeof result.totalUsers !== "number" ||
    !Number.isSafeInteger(result.totalUsers) ||
    !("aiQueriesToday" in result) ||
    typeof result.aiQueriesToday !== "number" ||
    !Number.isSafeInteger(result.aiQueriesToday) ||
    !("dateUtc" in result) ||
    typeof result.dateUtc !== "string"
  ) {
    throw new Error("The server returned incomplete dashboard metrics.");
  }
  return {
    totalUsers: result.totalUsers,
    aiQueriesToday: result.aiQueriesToday,
    dateUtc: result.dateUtc,
  };
}

export default function AdminDashboard() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(() => {
    const direct = getCached<DashboardMetrics>(ADMIN_METRICS_CACHE_KEY);
    if (direct) return direct;
    const preloaded = getCached<unknown>("api:/api/admin/dashboard");
    if (
      preloaded &&
      typeof preloaded === "object" &&
      "totalUsers" in preloaded &&
      typeof preloaded.totalUsers === "number" &&
      "aiQueriesToday" in preloaded &&
      typeof preloaded.aiQueriesToday === "number" &&
      "dateUtc" in preloaded &&
      typeof preloaded.dateUtc === "string"
    ) {
      return {
        totalUsers: preloaded.totalUsers,
        aiQueriesToday: preloaded.aiQueriesToday,
        dateUtc: preloaded.dateUtc,
      };
    }
    return null;
  });
  const [loading, setLoading] = useState(!metrics);
  const [error, setError] = useState("");

  const loadMetrics = useCallback(async (forceNetwork = false) => {
    setLoading(true);
    setError("");
    try {
      const data = await swrFetch<DashboardMetrics>(ADMIN_METRICS_CACHE_KEY, fetchAdminMetrics, {
        ttlMs: 60 * 1000,
        persist: false,
        forceNetwork,
        onUpdate: (fresh) => setMetrics(fresh),
      });
      setMetrics(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load dashboard metrics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMetrics(false);
  }, [loadMetrics]);

  return (
    <>
      <section className="tch-sec" aria-labelledby="admin-dashboard-title">
        <div className="row-between" style={{ gap: "1rem", flexWrap: "wrap", marginBottom: "1.1rem" }}>
          <div>
            <h2 id="admin-dashboard-title">Platform Overview</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void loadMetrics(true)}
            disabled={loading}
          >
            Refresh
          </button>
        </div>

        {error && <p className="notice" role="alert">{error}</p>}

        <div className="tch-stats">
          <article className="card tinted a-blue tch-stat">
            <span className="tch-stat-ico"><Icon name="users" size={20} /></span>
            <span className="tch-stat-num">
              <StatValue loading={loading && !metrics}>{metrics?.totalUsers.toLocaleString("en-IN") ?? "–"}</StatValue>
            </span>
            <span className="tch-stat-label">Users</span>
            <span className="tch-stat-sub">Students, teachers and admins</span>
          </article>

          <article className="card tinted a-blue tch-stat">
            <span className="tch-stat-ico"><Icon name="sparkle" size={20} /></span>
            <span className="tch-stat-num">
              <StatValue loading={loading && !metrics}>{metrics?.aiQueriesToday.toLocaleString("en-IN") ?? "–"}</StatValue>
            </span>
            <span className="tch-stat-label">AI Queries Today</span>
            <span className="tch-stat-sub">
              Student tutor messages
            </span>
          </article>

          <Link
            href="/CVBKadmin/users"
            className="card tinted a-blue tch-stat"
            style={{ textDecoration: "none" }}
          >
            <span className="tch-stat-ico">
              <Icon name="users" size={20} />
            </span>
            <span className="tch-stat-num adm-stat-word">Users</span>
            <span className="tch-stat-label">Users &amp; Roles</span>
            <span className="tch-stat-sub">Promote teachers &amp; assign classes</span>
          </Link>

          <Link
            href="/CVBKadmin/storage"
            className="card tinted a-blue tch-stat"
            style={{ textDecoration: "none" }}
          >
            <span className="tch-stat-ico">
              <Icon name="mock" size={20} />
            </span>
            <span className="tch-stat-num adm-stat-word">Audit</span>
            <span className="tch-stat-label">Storage &amp; Syllabus</span>
            <span className="tch-stat-sub">Audit PDFs, mocks &amp; chapters</span>
          </Link>
        </div>
      </section>

      <FlagsCard />
      <LiveMonitor />

      <section className="tch-sec" aria-labelledby="admin-dashboard-shortcuts">
        <h2 id="admin-dashboard-shortcuts">Quick links</h2>
        <OfferGrid items={QUICK_LINKS} three />
      </section>
    </>
  );
}
