SM LAUNDRY — GOOGLE APPS SCRIPT AUTOMATED DEPLOYMENT

What this adds
- GitHub Actions workflow: .github/workflows/deploy-apps-script.yml
- When Apps Script source files under apps-script/ change on main, GitHub Actions pushes the source to the existing Apps Script project and updates the existing Web App deployment.
- Manual run is also available from GitHub Actions > Deploy SM Laundry Google Apps Script > Run workflow.

IMPORTANT SAFETY
- This does not create a new spreadsheet, change spreadsheet data, or change the deployed Web App URL when the existing deployment ID is used.
- Never commit .clasprc.json, OAuth tokens, passwords, or secret values.
- The workflow will not run successfully until the source folder and three GitHub Actions secrets are configured.

REPOSITORY SOURCE LAYOUT
Create apps-script/ and place the CURRENT production Apps Script source files there:
- Code.gs and every other .gs / .html file used by the current Apps Script project
- appsscript.json (copy the existing manifest from Apps Script Project Settings / project files; do not replace it with a guessed manifest)

REQUIRED GITHUB ACTIONS SECRETS
Repository > Settings > Secrets and variables > Actions > New repository secret

1. GAS_SCRIPT_ID
   The Script ID from Apps Script > Project Settings > IDs > Script ID.
2. GAS_DEPLOYMENT_ID
   The deployment ID of the CURRENT Web App deployment. Obtain it from Deploy > Manage deployments > select the existing Web App deployment. Do not use the /exec URL as the deployment ID.
3. CLASPRC_JSON
   The clasp OAuth credentials JSON from the trusted setup computer after running clasp login. Store the entire contents as a GitHub Actions secret. Never paste it into chat or commit it to GitHub.

ONE-TIME LOCAL AUTH SETUP (Windows PowerShell)
1. Install Node.js LTS.
2. Open PowerShell and run:
   npm install -g @google/clasp
   clasp login
3. Complete Google's OAuth consent in the browser using the Google account that owns the Apps Script project.
4. Find the clasp credentials file at:
   $HOME\.clasprc.json
5. Open it locally and copy its complete JSON content directly into the GitHub Actions secret named CLASPRC_JSON. Do not send it to anyone or paste it in a chat.

DEPLOYMENT BEHAVIOUR
- Commit changes to apps-script/** on main to trigger deployment.
- GitHub Actions runs clasp push --force and updates the existing deployment ID.
- If the script source has multiple files, commit all of them together.
- Keep the current spreadsheet and current Apps Script Web App deployment. Do not create a replacement deployment unless deliberately migrating the /exec URL.

BEFORE TURNING ON AUTOMATIC DEPLOYMENT
The owner must supply/verify the current Apps Script Script ID, current Web App deployment ID, complete current Apps Script source files, and manifest. First run should be manual and verified. After that, commits to apps-script/** deploy automatically.
