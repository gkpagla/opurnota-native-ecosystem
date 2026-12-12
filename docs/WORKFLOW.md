# Saving and continuing work

1. Start a new AI session with AI-Handoff-Checkpoint.md and repository access. Give a source ZIP only when that AI cannot read the repo.
2. Ask the AI to read targeted files and update the checkpoint after each completed step.
3. Save source and checkpoint in a commit. Return the commit URL and concise test status.
4. Run the manual Source backup GitHub workflow when a ZIP is needed. Download important milestones to your private Drive backup folder. Artifact retention is 30 days and GitHub account quotas apply.
5. When native source is buildable, add APK CI and release signing. Reuse each app's release signing key for updates. Store keys in GitHub Secrets and a secure owner-controlled recovery location.

Repository access depends on each AI provider's permissions. A Drive folder or repository URL alone does not grant write access. If access is unavailable, return changed files or a ZIP and a checkpoint.

Chat context and source storage have different limits. A shorter handoff reduces repeated reading. Durable repository storage keeps committed files available independently of a chat's context window.
