use axum::http::Method;

/// Exact resources used by the checked-in frontend. Never expose an arbitrary
/// database table, RPC, storage bucket, or Edge Function through this service.
pub fn route_policy(path: &str, method: &Method) -> Option<bool> {
    let segments: Vec<_> = path.split('/').collect();
    // Reject encoded paths, dot segments and separators before URL joining.
    if path.contains('%')
        || path.contains('\\')
        || segments
            .iter()
            .any(|s| s.is_empty() || *s == "." || *s == "..")
    {
        return None;
    }
    let read = method == Method::GET || method == Method::HEAD;
    match segments.as_slice() {
        ["rest", "v1", table] => {
            let writable = matches!(
                *table,
                "outreach_threads"
                    | "outreach_messages"
                    | "outreach_classifications"
                    | "outreach_workflows"
                    | "outreach_status_events"
                    | "outreach_followup_tasks"
                    | "outreach_campaigns"
                    | "outreach_import_batches"
                    | "outreach_outbox"
                    | "outreach_reply_templates"
                    | "outreach_creator_suppression"
                    | "creator_memory"
            );
            let readable = writable
                || matches!(
                    *table,
                    "outreach_creator_events"
                        | "outreach_creator_monthly"
                        | "outreach_reply_history"
                        | "outreach_ingest_log"
                        | "v_outreach_analytics_summary"
                        | "creator_digest"
                );
            if readable && read {
                Some(false)
            } else if writable && matches!(*method, Method::POST | Method::PATCH | Method::DELETE) {
                Some(true)
            } else {
                None
            }
        }
        ["rest", "v1", "rpc", rpc] => {
            let readonly = matches!(
                *rpc,
                "get_dashboard_metrics" | "get_followup_due_threads" | "get_inbox_view"
            );
            let writable = matches!(*rpc, "requeue_stale_outbox" | "retry_failed_outbox");
            if readonly && (read || method == Method::POST) {
                Some(false)
            } else if writable && method == Method::POST {
                Some(true)
            } else {
                None
            }
        }
        ["functions", "v1", function] if method == Method::POST => match *function {
            "creators-proxy" | "creator-info" => Some(false),
            "reply-draft" => Some(true),
            _ => None,
        },
        ["storage", "v1", "object", "outreach-attachments", tail @ ..]
            if !tail.is_empty() && method == Method::POST =>
        {
            Some(true)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_and_write_classification() {
        assert_eq!(
            route_policy("rest/v1/outreach_threads", &Method::GET),
            Some(false)
        );
        assert_eq!(
            route_policy("rest/v1/outreach_threads", &Method::PATCH),
            Some(true)
        );
        assert_eq!(route_policy("rest/v1/creator_digest", &Method::PATCH), None);
        assert_eq!(
            route_policy("rest/v1/rpc/get_inbox_view", &Method::POST),
            Some(false)
        );
        assert_eq!(
            route_policy("rest/v1/rpc/retry_failed_outbox", &Method::POST),
            Some(true)
        );
        for path in [
            "rest/v1/payroll",
            "auth/v1/admin/users",
            "rest/v1/rpc/unknown",
            "functions/v1/unknown",
            "storage/v1/object/other/file",
            "rest/v1/../outreach_threads",
            "rest/v1/%6futreach_threads",
        ] {
            assert_eq!(route_policy(path, &Method::POST), None, "{path}");
        }
    }
}
