import { ArrowRight, Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Recommendation } from '../../types/models';

export function RecommendationList({ items }: { items: Recommendation[] }) {
  return (
    <section
      className="recommendations"
      aria-labelledby="recommendations-title"
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">Explainable suggestions</p>
          <h2 id="recommendations-title">Recommended courses</h2>
        </div>
      </div>
      {items.length ? (
        <div className="recommendation-grid">
          {items.map((item) => (
            <article key={item.course.id} className="recommendation-card">
              <div className="recommendation-score">
                <strong>{item.breakdown.total}</strong>
                <span>/100 suitability</span>
              </div>
              <div>
                <span className="level-pill">{item.course.difficulty}</span>
                <h3>{item.course.title}</h3>
                <p>{item.explanation}</p>
                <ul>
                  {item.evidence.map((evidence) => (
                    <li key={evidence}>{evidence}</li>
                  ))}
                </ul>
                <details>
                  <summary>See score breakdown</summary>
                  <dl>
                    <dt>Assessment gap</dt>
                    <dd>{item.breakdown.assessmentGap} × 45%</dd>
                    <dt>Followed tags</dt>
                    <dd>{item.breakdown.tagMatch} × 30%</dd>
                    <dt>Difficulty fit</dt>
                    <dd>{item.breakdown.difficultyFit} × 15%</dd>
                    <dt>Related engagement</dt>
                    <dd>{item.breakdown.engagement} × 10%</dd>
                  </dl>
                </details>
                <p className="disclaimer">{item.disclaimer}</p>
                <Link to={`/courses/${item.course.id}`}>
                  View course <ArrowRight size={16} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Compass size={32} />
          <h3>Set your study signals</h3>
          <p>
            Follow a few tags in your profile or complete a quiz to receive a
            transparent recommendation.
          </p>
          <Link className="button secondary" to="/profile">
            Update my profile
          </Link>
        </div>
      )}
    </section>
  );
}
