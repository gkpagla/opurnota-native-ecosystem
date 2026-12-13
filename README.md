# Opurnota native ecosystem

Private source repository https://github.com/gkpagla/opurnota-native-ecosystem and handoff checkpoint for Guest Android, Listener Android and Admin Next.js PWA. iOS currently uses the website PWA.

Start with AI-Handoff-Checkpoint.md. Read only files needed for the current task. Keep source changes and checkpoints committed together. Use GitHub commits as the source history and downloadable ZIPs as secondary backups.

Read AGENTS.md first. The native TypeScript logic layer is imported under apps/ and packages/; screens and the Android build are not added yet. Current web source is readable under references/current-web/user and references/current-web/admin, with an additional archived copy. Read targeted files only. Verify live rules from deployed code and database definitions before release.

Signed APK automation requires buildable app source, Android package names, a release signing key and CI configuration. Store credentials in GitHub Actions Secrets. Keep signing-key recovery copies in owner-controlled secure storage.

Run the Source backup workflow manually to create a downloadable ZIP. Artifacts have limited retention. Download important releases to a private Google Drive folder named Opurnota-Native-Backup. Drive synchronization is not configured.
