export const dashboardStyles = `
:root { font-family: Inter, ui-sans-serif, system-ui, sans-serif; color: #19231f; background: #f5f7f5; }
* { box-sizing: border-box; }
body { margin: 0; }
.shell { max-width: 1120px; margin: 0 auto; padding: 32px 24px 64px; }
.topbar { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #dce4de; padding-bottom: 20px; margin-bottom: 24px; }
.topbar h1 { margin: 0; font-size: 2rem; }
.eyebrow { margin: 0 0 4px; color: #516459; text-transform: uppercase; letter-spacing: .08em; font-size: .72rem; }
.identity { display: flex; align-items: center; gap: 12px; }
.workspace-name { font-weight: 650; }
.notice { padding: 12px 14px; border-radius: 8px; background: #edf5e9; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin-top: 20px; }
.panel { background: white; border: 1px solid #dce4de; border-radius: 12px; padding: 20px; }
.panel h2 { font-size: 1.05rem; margin: 0 0 16px; }
.field { display: grid; gap: 6px; margin: 0 0 14px; font-size: .9rem; }
.field input, select { font: inherit; padding: 10px; border: 1px solid #aab9ae; border-radius: 6px; min-height: 42px; }
button { border: 0; border-radius: 6px; background: #176b49; color: white; padding: 10px 14px; font: inherit; font-weight: 600; cursor: pointer; }
button:disabled { opacity: .55; cursor: not-allowed; }
.quiet { margin-inline-start: 8px; background: transparent; color: #176b49; }
.message { padding: 12px; border-radius: 7px; background: #e8f3e9; }
.error { background: #fcebea; color: #8c2521; }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; text-align: start; }
td, th { padding: 9px; border-bottom: 1px solid #e2e8e3; }
th { font-size: .8rem; color: #516459; }
@media (max-width: 640px) {
  .shell { padding: 20px 14px; }
  .topbar { align-items: flex-start; gap: 12px; flex-direction: column; }
  .identity { width: 100%; justify-content: space-between; }
}
`;
