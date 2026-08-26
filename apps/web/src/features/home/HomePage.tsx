import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  CircleHelp,
  Compass,
  GraduationCap,
  MessageSquare,
  Sparkles,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth";
import { AppShell } from "../../components/layout/AppShell";

export function HomePage() {
  const { user } = useAuth();
  return (
    <AppShell>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-copy-column">
            <p className="eyebrow">
              <Sparkles size={16} /> A friendlier way to learn code
            </p>
            <h1>
              Turn coding questions into <span>clear next steps.</span>
            </h1>
            <p className="hero-copy">
              Ask a supportive community, learn with approved tutors, and use
              transparent quiz insights to choose what to study next.
            </p>
            <div className="hero-actions">
              <Link className="button" to={user ? "/dashboard" : "/register"}>
                {user ? "Continue learning" : "Start learning free"}{" "}
                <ArrowRight size={18} />
              </Link>
              <Link className="button secondary" to="/courses">
                Browse courses
              </Link>
            </div>
            <div className="trust-row">
              <span>
                <CheckCircle2 /> Tutor-reviewed
              </span>
              <span>
                <CheckCircle2 /> Accessible by design
              </span>
              <span>
                <CheckCircle2 /> Recommendations you can understand
              </span>
            </div>
          </div>
          <aside
            className="hero-card"
            aria-label="How CodeNest supports your learning"
          >
            <div className="hero-card-top">
              <div>
                <span className="mini-label">Your CodeNest path</span>
                <h2>Small steps. Real progress.</h2>
              </div>
              <span className="friendly-orbit">
                <Sparkles size={20} />
              </span>
            </div>
            <ol className="learning-path">
              <li>
                <span>
                  <MessageSquare />
                </span>
                <div>
                  <strong>Ask</strong>
                  <small>Get unstuck with context</small>
                </div>
                <CheckCircle2 />
              </li>
              <li>
                <span>
                  <CircleHelp />
                </span>
                <div>
                  <strong>Check</strong>
                  <small>See what to strengthen</small>
                </div>
                <span className="step-number">2</span>
              </li>
              <li>
                <span>
                  <BookOpenCheck />
                </span>
                <div>
                  <strong>Learn</strong>
                  <small>Choose your next course</small>
                </div>
                <span className="step-number">3</span>
              </li>
            </ol>
            <Link to="/quizzes">
              Try a foundations check <ArrowRight size={16} />
            </Link>
          </aside>
        </div>
      </section>
      <section
        className="container community-strip"
        aria-label="CodeNest learning community"
      >
        <div>
          <Users />
          <span>
            <strong>Learn alongside others</strong>
            <small>
              Questions and explanations stay connected to real coding topics.
            </small>
          </span>
        </div>
        <div className="topic-cloud">
          <span>React</span>
          <span>TypeScript</span>
          <span>Node.js</span>
          <span>MongoDB</span>
        </div>
      </section>
      <section className="container section">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Everything in one learning loop</p>
            <h2>Confidence grows when the next step feels clear</h2>
            <p>
              Move between community help, focused courses, and low-pressure
              knowledge checks without losing context.
            </p>
          </div>
        </div>
        <div className="feature-grid">
          <Feature
            icon={<MessageSquare />}
            number="01"
            title="Ask in context"
            copy="Share code-friendly Markdown, use curated topics, and recognise the answer that helped you move forward."
          />
          <Feature
            icon={<GraduationCap />}
            number="02"
            title="Learn with people"
            copy="Follow tutor-created courses with focused lessons, transcripts, and progress that remains under your control."
          />
          <Feature
            icon={<Compass />}
            number="03"
            title="Choose with evidence"
            copy="See exactly why a course was suggested, review every score signal, and always make the final choice yourself."
          />
        </div>
      </section>
      <section className="container home-cta">
        <div>
          <p className="eyebrow">Ready when you are</p>
          <h2>Bring one question. Leave with a direction.</h2>
          <p>
            Join as a learner today, or apply to share your expertise as a
            CodeNest tutor.
          </p>
        </div>
        <div>
          <Link className="button" to={user ? "/questions" : "/register"}>
            {user ? "Ask the community" : "Create your learning space"}{" "}
            <ArrowRight size={18} />
          </Link>
          <Link className="button ghost" to="/questions">
            Explore community
          </Link>
        </div>
      </section>
    </AppShell>
  );
}
function Feature({
  icon,
  number,
  title,
  copy,
}: {
  icon: ReactNode;
  number: string;
  title: string;
  copy: string;
}) {
  return (
    <article className="feature-card">
      <div className="feature-card-top">
        <div className="feature-icon">{icon}</div>
        <span>{number}</span>
      </div>
      <h3>{title}</h3>
      <p>{copy}</p>
      <span className="feature-link">
        Learn at your pace <ArrowRight size={16} />
      </span>
    </article>
  );
}
