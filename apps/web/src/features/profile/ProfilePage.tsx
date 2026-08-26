import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { request } from "../../api";
import { useAuth, type User } from "../../auth";
import { Page } from "../../components/layout/AppShell";
import { ProtectedRoute } from "../../components/routing/ProtectedRoute";
import { Alert } from "../../components/ui/Feedback";
import type { Tag } from "../../types/models";
import { errorText } from "../../utils/format";

export function ProfilePage() {
  const { user, token, setSession } = useAuth();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [followed, setFollowed] = useState<string[]>(user?.followedTags || []);
  const { data: tags = [] } = useQuery({
    queryKey: ["tags"],
    queryFn: () => request<Tag[]>("/tags"),
  });
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;
    const data = new FormData(event.currentTarget);
    try {
      const updated = await request<User>("/me", token, {
        method: "PATCH",
        body: JSON.stringify({
          displayName: data.get("displayName"),
          skillLevel: data.get("skillLevel"),
          followedTagIds: followed,
        }),
      });
      setSession(token || "", updated);
      queryClient.invalidateQueries({ queryKey: ["recommendations"] });
      setMessage("Profile updated.");
      setError("");
    } catch (caught) {
      setError(errorText(caught));
    }
  };
  const clear = async () => {
    if (
      !window.confirm(
        "Clear followed tags, lesson progress, and quiz attempts? This cannot be undone.",
      )
    )
      return;
    try {
      const result = await request<{ message: string }>(
        "/me/learning-data",
        token,
        { method: "DELETE" },
      );
      setFollowed([]);
      if (user) setSession(token || "", { ...user, followedTags: [] });
      queryClient.invalidateQueries({ queryKey: ["recommendations"] });
      setMessage(result.message);
    } catch (caught) {
      setError(errorText(caught));
    }
  };
  return (
    <ProtectedRoute>
      <Page>
        <div className="narrow">
          <p className="eyebrow">Profile</p>
          <h1>Shape your learning signals</h1>
          <p>
            Followed topics and watch time are visible, controllable signals.
            They are never treated as proof of mastery.
          </p>
          {message && (
            <p className="success-message" role="status">
              {message}
            </p>
          )}
          {error && <Alert>{error}</Alert>}
          <form className="form-card" onSubmit={save}>
            <label>
              Display name
              <input
                name="displayName"
                defaultValue={user?.displayName}
                required
                autoComplete="name"
              />
            </label>
            <label>
              Current confidence
              <select name="skillLevel" defaultValue={user?.skillLevel}>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </label>
            <fieldset>
              <legend>Followed topics</legend>
              <div className="tag-select">
                {tags.map((tag) => (
                  <label
                    key={tag._id}
                    className={
                      followed.includes(tag._id)
                        ? "tag-toggle selected"
                        : "tag-toggle"
                    }
                  >
                    <input
                      type="checkbox"
                      checked={followed.includes(tag._id)}
                      onChange={() =>
                        setFollowed((current) =>
                          current.includes(tag._id)
                            ? current.filter((id) => id !== tag._id)
                            : [...current, tag._id],
                        )
                      }
                    />
                    {tag.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <button className="button">Save profile</button>
          </form>
          <section className="danger-zone">
            <h2>Clear learning analytics</h2>
            <p>
              This removes followed tags, lesson progress and quiz attempts,
              which also removes their use in future recommendations. Your
              public questions and answers remain available.
            </p>
            <button className="button danger" type="button" onClick={clear}>
              Clear my learning data
            </button>
          </section>
        </div>
      </Page>
    </ProtectedRoute>
  );
}
