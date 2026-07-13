import React from 'react';
import { useTranslation } from 'react-i18next';

const PHASE_KEYS = ['p0', 'p1', 'p2', 'p3', 'p4', 'p5'];
const STATUS_CLASS = { done: 'rm-status-done', in_progress: 'rm-status-progress', pending: 'rm-status-pending' };

export default function Roadmap() {
  const { t } = useTranslation();
  const statusLabel = {
    done: t('roadmap.statusDone'),
    in_progress: t('roadmap.statusInProgress'),
    pending: t('roadmap.statusPending'),
  };
  const decisions = t('roadmap.decisions', { returnObjects: true });

  return (
    <div className="roadmap">
      <div className="roadmap-phases">
        {PHASE_KEYS.map(key => {
          const p = t(`roadmap.phases.${key}`, { returnObjects: true });
          const tasks = Array.isArray(p.tasks) ? p.tasks : [];
          return (
            <div key={key} className={`card roadmap-phase ${STATUS_CLASS[p.status] || ''}`}>
              <div className="roadmap-phase-hd">
                <span className="roadmap-tag">{p.tag}</span>
                <h3 className="roadmap-phase-title">{p.title}</h3>
                <span className={`badge roadmap-badge ${STATUS_CLASS[p.status] || ''}`}>
                  {statusLabel[p.status] || p.status}
                </span>
              </div>
              <div className="roadmap-meta">
                <span><strong>{t('roadmap.durationLabel')}:</strong> {p.duration}</span>
              </div>
              <p className="roadmap-goal"><strong>{t('roadmap.goalLabel')}:</strong> {p.goal}</p>
              <div className="roadmap-tasks-label">{t('roadmap.tasksLabel')}</div>
              <ul className="roadmap-tasks">
                {tasks.map((task, i) => <li key={i}>{task}</li>)}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="card roadmap-decisions">
        <div className="card-header"><span className="card-title">{t('roadmap.decisionsTitle')}</span></div>
        <div className="card-body">
          <ul className="roadmap-decision-list">
            {Array.isArray(decisions) && decisions.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
