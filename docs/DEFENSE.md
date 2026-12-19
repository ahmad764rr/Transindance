# LabTrace evaluation rehearsal

Use the supplied subject as the specification and [EvalHub](https://www.42evalhub.com/common/fttranscendence) as a rehearsal checklist. All four members must attend. Before submission, compare the README assignments with actual work and add the real coordination process, challenges, fixes and per-person evidence. Check the exact history that will be graded with `git shortlog -sne HEAD` and `git log --oneline --stat`. Each person should explain a feature they implemented and make a small change on request.

## Start and inspect

1. On Linux, use `sh docs/rehearse.sh` with port 8443 available. The script starts an isolated Compose project, prints the stop command, runs tests in the app container and displays temporary credentials locally. It does not repair a previous database. For the single-command deployment demonstration use `docker compose up --build` with your prepared .env and no other deployment on port 8443.
2. Check both services. Verify the HTTPS certificate on the evaluation machine. Open Privacy Policy and Terms from sign-in. Keep the Chrome Console and Network panels open during navigation and form tests. Check for JavaScript errors, mobile overflow and unexpected HTTP connections.
3. Use separate browser profiles for Maya, Omar and the administrator. Try invalid input and then valid sign-up and sign-in. Explain the salted password hash, cookie settings, role checks and the ignored .env file. Never display the secrets during screen sharing.

## Module demonstrations

| Claim | Points | Evidence to show |
|---|---:|---|
| Frameworks | 2 | Trace a record from the React form through Flask to a saved revision. |
| Organizations | 2 | Create a temporary lab, add a member, rename it, edit a record, remove the member and delete only the temporary lab. |
| Permissions | 2 | Use Accounts as administrator to create, edit and delete a spare user. Switch a workspace editor to viewer and verify writes are denied. |
| Real time | 2 | Open the same record twice. Post a comment, observe it in the other session, disconnect and reconnect. Save competing edits and show the stale editor receives a conflict. |
| Analytics | 2 | Filter by date and member. Have a teammate add a record. Check charts, export CSV and compare it with the filtered view. Print to PDF. |
| Dependency checks | 2 | In Mathematics Notebook open Dependencies. Trace the old pairing lemma through the proof to the paper. Record a check, revise the lemma again and show that the old decision no longer applies. Explain revision keys, the queue and visited set. |
| ORM | 1 | Show Record, Revision and Citation relationships and the transaction rollback test. |
| Search | 1 | Create at least 16 records in a temporary lab. Show both pages, reverse the sort and filter by type, project and date. |
| Files | 1 | Upload a CSV and image, inspect progress and previews, reject a malformed file, remove a photo and compare revisions. Test access after removing a member. |
| Notifications | 1 | Create, edit and delete a test record. Check the other user's inbox and mark it read. |
| GitHub OAuth | 1 | Configure the callback and both credentials. Demonstrate live authorization with a verified email. Mock responses alone cannot establish this point. |

The maximum claimed is 17. Losing OAuth and the custom module leaves 14 with no margin. Do not count a module that fails any required part.

## Finding demo photos

In Motor Controls Lab, open A · Baseline response and B · Tuned response. In Deformable Mirror Lab, open Forward sweep. Both members see the same attachments. The mathematics workspace has no photo. If an older installation has empty accounts, use the isolated rehearsal to compare before touching any existing volume. Never delete a volume to refresh the examples.
