import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, ShieldCheck, Tags, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { request } from "../../api";
import { useAuth } from "../../auth";
import { Page } from "../../components/layout/AppShell";
import { ProtectedRoute } from "../../components/routing/ProtectedRoute";
import { Alert, EmptyState, Loading } from "../../components/ui/Feedback";
import type { Author, Tag } from "../../types/models";
import { errorText } from "../../utils/format";

type TutorRequest = { _id: string; displayName: string; email: string };
type OpenReport = {
  _id: string;
  targetType: string;
  reason: string;
  reporterId: Author;
  context: { summary: string; href?: string };
};

export function AdminPage() {
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pendingAction, setPendingAction] = useState("");

  const tutorsQuery = useQuery({
    queryKey: ["tutor-requests"],
    queryFn: () => request<TutorRequest[]>("/admin/tutor-requests", token),
    enabled: Boolean(token),
  });

  const reportsQuery = useQuery({
    queryKey: ["reports"],
    queryFn: () => request<OpenReport[]>("/admin/reports", token),
    enabled: Boolean(token),
  });

  const tagsQuery = useQuery({
    queryKey: ["admin-tags"],
    queryFn: () => request<Tag[]>("/admin/tags", token),
    enabled: Boolean(token),
  });

  const tutors = tutorsQuery.data ?? [];
  const reports = reportsQuery.data ?? [];
  const tags = tagsQuery.data ?? [];

  const run = async (
    key: string,
    work: () => Promise<unknown>,
    queryKey: string[],
    success: string,
  ) => {
    setPendingAction(key);
    setMessage("");
    setError("");

    try {
      await work();
      await queryClient.invalidateQueries({ queryKey });
      setMessage(success);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setPendingAction("");
    }
  };

  const decide = (id: string, decision: "approved" | "rejected") =>
    run(
      id,
      () =>
        request(`/admin/tutor-requests/${id}`, token, {
          method: "PATCH",
          body: JSON.stringify({ decision }),
        }),
      ["tutor-requests"],
      `Tutor request ${decision}.`,
    );

  const moderate = (id: string, action: "dismissed" | "hidden") =>
    run(
      id,
      () =>
        request(`/admin/reports/${id}`, token, {
          method: "PATCH",
          body: JSON.stringify({ action }),
        }),
      ["reports"],
      `Report ${action}.`,
    );

  const loadError = tutorsQuery.error || reportsQuery.error || tagsQuery.error;
  const isLoading =
    tutorsQuery.isLoading || reportsQuery.isLoading || tagsQuery.isLoading;

  return (
    <ProtectedRoute roles={["admin"]}>
      <Page>
        <div className="page-heading">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>Keep CodeNest supportive and safe</h1>
            <p>
              Review access requests, moderate content with context, and
              maintain the controlled topic catalogue.
            </p>
          </div>
        </div>

        {message && (
          <p className="success-message" role="status">
            {message}
          </p>
        )}

        {(error || loadError) && <Alert>{error || errorText(loadError)}</Alert>}

        {isLoading ? (
          <Loading />
        ) : (
          <>
            <section
              className="workspace-summary"
              aria-label="Administration summary"
            >
              <div>
                <Users aria-hidden="true" />
                <span>
                  <strong>{tutors.length}</strong>
                  <small>Pending tutors</small>
                </span>
              </div>

              <div>
                <ShieldCheck aria-hidden="true" />
                <span>
                  <strong>{reports.length}</strong>
                  <small>Open reports</small>
                </span>
              </div>

              <div>
                <Tags aria-hidden="true" />
                <span>
                  <strong>{tags.filter((tag) => tag.active).length}</strong>
                  <small>Active topics</small>
                </span>
              </div>
            </section>

            <div className="admin-grid">
              <section className="content-section admin-panel">
                <div className="panel-heading">
                  <span>
                    <Users aria-hidden="true" />
                  </span>
                  <div>
                    <h2>Tutor applications</h2>
                    <p>
                      Approve applicants who are ready to own and review
                      learning material.
                    </p>
                  </div>
                </div>

                {tutors.length ? (
                  tutors.map((tutor) => (
                    <div className="admin-row" key={tutor._id}>
                      <div>
                        <strong>{tutor.displayName}</strong>
                        <span>{tutor.email}</span>
                      </div>

                      <div>
                        <button
                          className="button small"
                          disabled={Boolean(pendingAction)}
                          onClick={() => decide(tutor._id, "approved")}
                        >
                          {pendingAction === tutor._id ? "Working…" : "Approve"}
                        </button>
                        <button
                          className="button small secondary"
                          disabled={Boolean(pendingAction)}
                          onClick={() => decide(tutor._id, "rejected")}
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <EmptyState icon={<Users />} title="No pending applications">
                    All tutor applications have been reviewed.
                  </EmptyState>
                )}
              </section>

              <section className="content-section admin-panel">
                <div className="panel-heading amber">
                  <span>
                    <ShieldCheck aria-hidden="true" />
                  </span>
                  <div>
                    <h2>Open reports</h2>
                    <p>
                      Inspect the reported content before dismissing or hiding
                      it.
                    </p>
                  </div>
                </div>

                {reports.length ? (
                  reports.map((item) => (
                    <article className="report-card" key={item._id}>
                      <div className="report-meta">
                        <span className="status-pill">{item.targetType}</span>
                        <span>
                          Reported by{" "}
                          {item.reporterId?.displayName || "CodeNest member"}
                        </span>
                      </div>

                      <strong>{item.reason}</strong>
                      <blockquote>{item.context.summary}</blockquote>

                      {item.context.href && (
                        <Link to={item.context.href}>
                          Review in context{" "}
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                      )}

                      <div className="action-row">
                        <button
                          className="button small secondary"
                          disabled={Boolean(pendingAction)}
                          onClick={() => moderate(item._id, "dismissed")}
                        >
                          {pendingAction === item._id ? "Working…" : "Dismiss"}
                        </button>
                        <button
                          className="button small danger"
                          disabled={Boolean(pendingAction)}
                          onClick={() => moderate(item._id, "hidden")}
                        >
                          Hide content
                        </button>
                      </div>
                    </article>
                  ))
                ) : (
                  <EmptyState icon={<ShieldCheck />} title="No open reports">
                    The moderation queue is clear.
                  </EmptyState>
                )}
              </section>
            </div>

            <TagCatalogue
              tags={tags}
              token={token}
              busy={pendingAction}
              setError={setError}
              run={run}
            />
          </>
        )}
      </Page>
    </ProtectedRoute>
  );
}

function TagCatalogue({
  tags,
  token,
  busy,
  setError,
  run,
}: {
  tags: Tag[];
  token: string | null;
  busy: string;
  setError: (value: string) => void;
  run: (
    key: string,
    work: () => Promise<unknown>,
    queryKey: string[],
    success: string,
  ) => Promise<void>;
}) {
  const [creating, setCreating] = useState(false);

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    await run(
      "create-tag",
      () =>
        request("/admin/tags", token, {
          method: "POST",
          body: JSON.stringify(Object.fromEntries(data)),
        }),
      ["admin-tags"],
      "Topic created.",
    );

    form.reset();
    setCreating(false);
  };

  return (
    <section className="content-section tag-catalogue">
      <div className="section-heading compact">
        <div>
          <p className="eyebrow">Controlled catalogue</p>
          <h2>Programming topics</h2>
          <p>
            Descriptions help learners choose accurate tags for questions and
            study signals.
          </p>
        </div>

        <button
          className="button secondary small"
          type="button"
          onClick={() => setCreating((value) => !value)}
        >
          <Plus size={16} aria-hidden="true" />{" "}
          {creating ? "Cancel" : "New topic"}
        </button>
      </div>

      {creating && (
        <form className="tag-create-form" onSubmit={create}>
          <label>
            Name
            <input name="name" minLength={2} required />
          </label>
          <label>
            Slug
            <input name="slug" minLength={2} pattern="[a-z0-9-]+" required />
          </label>
          <label className="wide-field">
            Description
            <input name="description" minLength={4} maxLength={240} required />
          </label>
          <button className="button" disabled={Boolean(busy)}>
            Create topic
          </button>
        </form>
      )}

      <div className="tag-admin-list">
        {tags.map((tag) => (
          <TagRow
            key={tag._id}
            tag={tag}
            token={token}
            busy={busy}
            setError={setError}
            run={run}
          />
        ))}
      </div>
    </section>
  );
}

function TagRow({
  tag,
  token,
  busy,
  setError,
  run,
}: {
  tag: Tag;
  token: string | null;
  busy: string;
  setError: (value: string) => void;
  run: (
    key: string,
    work: () => Promise<unknown>,
    queryKey: string[],
    success: string,
  ) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");

    await run(
      tag._id,
      () =>
        request(`/admin/tags/${tag._id}`, token, {
          method: "PATCH",
          body: JSON.stringify(Object.fromEntries(data)),
        }),
      ["admin-tags"],
      "Topic updated.",
    );

    setEditing(false);
  };

  const toggle = () =>
    run(
      tag._id,
      () =>
        request(`/admin/tags/${tag._id}`, token, {
          method: "PATCH",
          body: JSON.stringify({ active: !tag.active }),
        }),
      ["admin-tags"],
      `Topic ${tag.active ? "disabled" : "activated"}.`,
    );

  return editing ? (
    <form className="tag-admin-row editing" onSubmit={save}>
      <input
        name="name"
        defaultValue={tag.name}
        required
        aria-label="Topic name"
      />
      <input
        name="slug"
        defaultValue={tag.slug}
        required
        aria-label="Topic slug"
      />
      <input
        name="description"
        defaultValue={tag.description}
        required
        aria-label="Topic description"
      />
      <div className="action-row">
        <button className="button small" disabled={Boolean(busy)}>
          Save
        </button>
        <button
          className="button secondary small"
          type="button"
          onClick={() => setEditing(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  ) : (
    <div className="tag-admin-row">
      <div>
        <span className={tag.active ? "status-pill approved" : "status-pill"}>
          {tag.active ? "active" : "inactive"}
        </span>
        <strong>{tag.name}</strong>
        <small>{tag.slug}</small>
      </div>
      <p>{tag.description}</p>
      <div className="action-row">
        <button
          className="button secondary small"
          type="button"
          onClick={() => setEditing(true)}
        >
          Edit
        </button>
        <button
          className="button ghost small"
          type="button"
          disabled={Boolean(busy)}
          onClick={toggle}
        >
          {tag.active ? "Disable" : "Activate"}
        </button>
      </div>
    </div>
  );
}
