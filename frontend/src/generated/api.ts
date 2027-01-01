/**
 * Generated from src/generated/openapi.json by scripts/api-types.mjs. Do not edit by hand:
 * change the backend, then run `npm run gen:api`.
 */

export interface paths {
    "/api/admin/alerts/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Send Test Alert
         * @description Sends a test line to ALERT_WEBHOOK_URL and waits for the answer: `sent` says whether
         *     the address took it, `to` where it went (a host, never the address). 409 while alerts
         *     are off.
         */
        post: operations["send_test_alert_api_admin_alerts_test_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/api-tokens": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Api Tokens
         * @description The karaoke request tokens: id, name, prefix and scopes. Never the token itself.
         */
        get: operations["list_api_tokens_api_admin_api_tokens_get"];
        put?: never;
        /**
         * Create Api Token
         * @description Make a karaoke request token. The token and callback secret are in this answer once.
         */
        post: operations["create_api_token_api_admin_api_tokens_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/api-tokens/{token_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Revoke Api Token
         * @description Revoke a karaoke request token. It stops working at once.
         */
        delete: operations["revoke_api_token_api_admin_api_tokens__token_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/bin": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read Bin
         * @description The deleted songs the server still keeps: `songs`, newest first, each with its bin
         *     `entry`, `title`, `artist`, who made and who deleted it, `deleted_at`, the `seconds_left`
         *     before it is removed for good and its `bytes`; `keep_days` (BIN_KEEP_DAYS, 0 when the bin
         *     is off) and the `bytes` of all of it. Only the owner reads it.
         */
        get: operations["read_bin_api_admin_bin_get"];
        put?: never;
        post?: never;
        /**
         * Empty Bin
         * @description Deletes everything in the bin for good. Answers the bin as it is now.
         */
        delete: operations["empty_bin_api_admin_bin_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/bin/{entry}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete From Bin
         * @description Deletes one song of the bin for good. 404 when it is not there. Answers the bin as it
         *     is now.
         */
        delete: operations["delete_from_bin_api_admin_bin__entry__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/bin/{entry}/restore": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Restore From Bin
         * @description Puts a deleted song back in the library with its files, as it was. 404 when it is not
         *     in the bin, 409 when a song with its id is in the library again, 507 when the library
         *     could not be saved (the song then stays in the bin). Answers the bin as it is now.
         */
        post: operations["restore_from_bin_api_admin_bin__entry__restore_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/client-errors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Clear Client Errors
         * @description Clears the rolled-up browser errors. Answers the reports as they now stand.
         *     The owner only.
         */
        delete: operations["clear_client_errors_api_admin_client_errors_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/feedback/{item_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Dismiss Feedback
         * @description Removes one feedback report the owner has dealt with. 404 when it is not there.
         *     Answers the reports as they now stand. The owner only.
         */
        delete: operations["dismiss_feedback_api_admin_feedback__item_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Admin Login
         * @description Trades the admin passphrase for a token the page sends as X-Admin-Token.
         */
        post: operations["admin_login_api_admin_login_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read Settings
         * @description Every setting: its value now, what the environment alone gives, and its options.
         */
        get: operations["read_settings_api_admin_settings_get"];
        /**
         * Save Settings
         * @description Saves changes by setting id (null forgets a saved value) and answers with every
         *     setting as it now stands. All of the changes are saved or none.
         */
        put: operations["save_settings_api_admin_settings_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read Stats
         * @description The Server stats page: `server` (version, running since), `library` (songs, music,
         *     how they were made, where they came from, who made them), `activity` (songs made and
         *     failed day by day for 30 days, the last 30 days and everything counted, why songs
         *     failed, how long the cloud machines ran), `disk` (the data folder by what is in it, and
         *     what is free), `shows` (what every room's shows have sung in 30 nights), `youtube`
         *     (whether it still answers), `watch` (whether alerts are on, and the last daily check)
         *     `cloud_app` (whether the deployed cloud app is as new as this server) and `cloud_limit`
         *     (the daily ceiling on cloud time, and what the last 24 hours used of it). Days are the
         *     asker's (`tz`). Only the owner reads it.
         */
        get: operations["read_stats_api_admin_stats_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Admin Status
         * @description Whether this server has an admin passphrase, and whether this browser has given it.
         */
        get: operations["admin_status_api_admin_status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Auth Login */
        post: operations["auth_login_api_auth_login_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Auth Logout */
        post: operations["auth_logout_api_auth_logout_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/show-login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sign in to run a show only
         * @description Trades the show passphrase (SHOW_PASSWORD) for a show token: send it in
         *     `X-Show-Token`. It opens what a show reads (the songs, the YouTube search, the show's
         *     videos, the media) and nothing that changes the library. 403 on a server with no show
         *     passphrase; wrong guesses are limited per address, apart from studio ones.
         */
        post: operations["auth_show_login_api_auth_show_login_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/show-renew": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Renew a show sign-in that is still good
         * @description Trades a show token that is still good for a new one, good for seven days from now
         *     (`{token, expires_in}`, also the `show_token` cookie). The host screen asks when it opens
         *     and every few hours while it is open, so a venue that runs a show every week is not
         *     signed out in the middle of one.
         *
         *     It renews show tokens only: a show token changes nothing on the server, and the studio's
         *     session keeps its seven days. Without a good show token it answers `{"status": "none"}`
         *     and sets nothing: never 401, which the host screen takes for being signed out. Changing
         *     SHOW_PASSWORD still ends every show sign-in, renewed or not.
         */
        post: operations["auth_show_renew_api_auth_show_renew_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Auth Status */
        get: operations["auth_status_api_auth_status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/background/{bg_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Delete an uploaded stage background
         * @description Deletes an uploaded background the studio has replaced or removed. Its id is kept
         *     only by the browser that uploaded it, so nothing else can say the file is unused.
         *
         *     `deleted` is false when the file was already gone, or when a video that was asked for
         *     with it is still queued or rendering: the file is then deleted when that render ends.
         */
        delete: operations["delete_background_api_background__bg_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/capabilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Capabilities
         * @description Separation presets and the lyric alignment engine, with reasons when one cannot run.
         */
        get: operations["capabilities_api_capabilities_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/client-errors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Report Client Error
         * @description Counts a browser-side failure. Open without a sign-in, rate-limited, and never
         *     stores a query string. 429 when this address has sent too many lately.
         */
        post: operations["report_client_error_api_client_errors_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/demo-song": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Open the demo song, making it first if needed
         * @description The studio's demo song: a minute of synthesised music with word-timed lyrics, made on
         *     the spot (about a second, no download and no model), so there is a song to try before a
         *     first real one has been separated. One per server, made by "Karaoke Studio"; when it is
         *     already in the library that one is answered, whatever has been done to it since.
         *
         *     Answers `{project_id, status, created}`. 507 when the disk is too full to make it.
         */
        post: operations["open_demo_song_api_demo_song_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Send Feedback
         * @description Keeps a note somebody sent and answers `{ok: true}`. 429 when this address has sent
         *     too many lately, 507 when the disk would not write.
         */
        post: operations["send_feedback_api_feedback_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Version, update and drain status */
        get: operations["health_check_api_health_get"];
        put?: never;
        /** Check for or start an update (legacy path) */
        post: operations["system_update_action_health"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/karaoke-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Recent karaoke requests */
        get: operations["list_karaoke_requests_api_karaoke_requests_get"];
        put?: never;
        /**
         * Ask for a karaoke song in plain language
         * @description Resolve the words to a song, queue the normal pipeline, and return a request id to poll.
         *
         *     Send `Idempotency-Key` so a retry does not start a second job. When the same song with
         *     the same key is already in the library, that song is reused.
         */
        post: operations["create_karaoke_request_api_karaoke_requests_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/karaoke-requests/{request_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Poll a karaoke request */
        get: operations["get_karaoke_request_api_karaoke_requests__request_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/karaoke-requests/{request_id}/choice": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Pick one of the songs an ambiguous request listed */
        post: operations["choose_karaoke_request_api_karaoke_requests__request_id__choice_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/process": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Process Track */
        post: operations["process_track_api_process_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Project */
        get: operations["get_project_api_project__project_id__get"];
        put?: never;
        post?: never;
        /** Delete Project */
        delete: operations["delete_project_api_project__project_id__delete"];
        options?: never;
        head?: never;
        /**
         * Update Project Metadata
         * @description Updates a project's title, artist, singer part names and/or the key set by hand.
         *
         *     Persists changes atomically to projects.json under PROJECTS_LOCK and
         *     refreshes the embedded YouTube metadata package if present.
         *
         *     A new title or artist is taken only from the nickname that made the song (`user`) or
         *     from the server's owner (403 otherwise); part names and the key are anybody's to set.
         */
        patch: operations["update_project_metadata_api_project__project_id__patch"];
        trace?: never;
    };
    "/api/project/{project_id}/album": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the songs of an album
         * @description The album's songs in order (number, title, start and end in seconds, whether the name
         *     is a stand-in such as "Track 3"), where the list came from (`source`: the recording's
         *     chapters, a music catalog's track list, or the pauses between songs), and for each song
         *     already made from the album its `project_id` and `project_status`.
         */
        get: operations["get_album_api_project__project_id__album_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/album/songs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Make songs from an album
         * @description Starts each picked song of the album as a song of its own (project id
         *     `<album id>-tNN`), cut out of the album's audio. A song already made or being made is
         *     left as it is; a failed or cancelled one starts again. A `title` renames the song (and
         *     the album's list), `artist` the album's artist; both find the lyrics. Returns each
         *     song's `project_id` and `status`, in the order picked.
         */
        post: operations["make_album_songs_api_project__project_id__album_songs_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/album/whole": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Make a whole album recording one song
         * @description Makes the recording one song after all, as if it were not an album: for a long song
         *     that was taken for an album, or an album sung through. A link's recording must be no
         *     longer than `MAX_SONG_MINUTES`.
         */
        post: operations["make_album_whole_api_project__project_id__album_whole_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/backdrop": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Project Backdrop
         * @description The song's cover art exactly as video exports draw it (filled and treated the look's
         *     way; blurred and darkened without a look), so the stage preview shows the same image
         *     instead of imitating it. An unknown look is answered with 400.
         *
         *     Rendered once per thumbnail and size into the output folder, under the project's prefix so
         *     deleting the project removes it, and kept and sent as WebP (a PNG only where Pillow cannot
         *     write one). A browser asks every time whether its copy is still the one and is told so
         *     without the picture being sent again.
         */
        get: operations["get_project_backdrop_api_project__project_id__backdrop_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cancel Project
         * @description Cancels the song's intake if one is running. Only the cancel events a running job
         *     registered are set, and the status changes only while the intake is busy: a cancel that
         *     arrives once the song is ready (a race, or a second tab) leaves it ready, and leaves no
         *     set event behind for a later job to trip over. cancelled says whether anything was.
         */
        post: operations["cancel_project_api_project__project_id__cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/cancel-render": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cancel Render
         * @description Cancels the song's render if one is queued or running, on the same terms as
         *     cancel_project: a render that already finished keeps its result, and the next render
         *     does not start out cancelled.
         */
        post: operations["cancel_render_api_project__project_id__cancel_render_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/chords": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get project harmonic chord progression with on-demand auto-backfill
         * @description Returns the project's chord progression, detecting it from the instrumental (without
         *     re-separating) if it has none yet. Optionally transposed by `semitones`.
         */
        get: operations["get_project_chords_api_project__project_id__chords_get"];
        put?: never;
        /**
         * Update project chord progression segments atomically with strict validation
         * @description Atomically updates a project's chord progression segments.
         *
         *     Enforces strict interval monotonicity: start < end for each chord,
         *     and end_i <= start_{i+1} across all consecutive segments. Non-overlapping
         *     intervals are strictly enforced; violations reject with HTTP 422.
         *     Persists atomically to projects.json under PROJECTS_LOCK.
         */
        post: operations["update_project_chords_endpoint_api_project__project_id__chords_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/chords/detect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Force re-detection of project harmonic chord progression
         * @description Forces re-detection of the project's harmonic chord progression from the instrumental
         *     stem, overwriting any stored progression.
         */
        post: operations["force_redetect_chords_api_project__project_id__chords_detect_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/cover": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Project Cover
         * @description The song's cover art as a small square, for lists and headers: the middle of the
         *     picture at 96 or 192 px, a few kB where the downloaded picture is around a hundred.
         *
         *     Made once per picture and size into the output folder, under the project's prefix so
         *     deleting the project removes it. A picture Pillow cannot read is sent as it is.
         */
        get: operations["get_project_cover_api_project__project_id__cover_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/export/ass": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export Project Ass
         * @description Export synchronized Advanced SubStation Alpha (.ass) subtitles for a project.
         *
         *     Supports aspect ratios ('16:9' or '9:16'), visual theme presets, progressive \kf tags,
         *     line-by-line illumination mode, font size scaling, direct color overrides,
         *     and optional transposed chords on Layer 2.
         *     Does NOT require prior video rendering.
         */
        get: operations["export_project_ass_api_project__project_id__export_ass_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/export/audio/{stem_type}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export Project Audio Stem
         * @description Export an audio stem (instrumental, vocals, master mix, or a vocal part the song has
         *     been split into) with RFC 6266 attachment header.
         */
        get: operations["export_project_audio_stem_api_project__project_id__export_audio__stem_type__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/export/chord-sheet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export Project Chord Sheet
         * @description The same sheet as a plain-text download: no time tags and no markup, chords over
         *     their words in a typeface whose letters are all one width.
         */
        get: operations["export_project_chord_sheet_api_project__project_id__export_chord_sheet_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/export/lrc": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export Project Lrc
         * @description Export project lyric lines as standard UTF-8 .lrc subtitle file.
         */
        get: operations["export_project_lrc_api_project__project_id__export_lrc_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/favorite": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Keep a song among someone's favourites, or drop it
         * @description Adds the nickname to the song's `favorited_by`, or takes it off. Favourites are kept
         *     under a nickname, like the songs somebody made (`created_by`): whoever uses that
         *     nickname, on any device, has the same ones. A nickname is told apart whatever its
         *     capitals, and is listed as it was first given.
         *
         *     Answers `{project_id, favorite, favorited_by}`. 409 when the song's list is full.
         */
        put: operations["set_project_favorite_api_project__project_id__favorite_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/lyrics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Update Lyrics */
        post: operations["update_lyrics_api_project__project_id__lyrics_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/lyrics-reviewed": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Mark a song's lyrics as right, or take the mark off
         * @description When the lyric check doubts a song's lyrics (another song's, or another version's)
         *     and somebody has listened and found them right: keeps a fingerprint of the saved lines'
         *     words as `lyrics_reviewed`, and the check's warning (the studio's check-up, the host
         *     screen's note) stays off until the words change. Re-timing leaves the mark; other words,
         *     a retyped, added or deleted line bring the warning back. `reviewed: false` takes the
         *     mark off.
         *
         *     Answers `{project_id, lyrics_reviewed}`: the fingerprint, or null.
         */
        put: operations["set_lyrics_reviewed_api_project__project_id__lyrics_reviewed_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/lyrics/candidates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Lyric Candidates */
        get: operations["get_lyric_candidates_api_project__project_id__lyrics_candidates_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/lyrics/heard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Heard Lyrics
         * @description The words written down from what was heard sung, for a listing that is the wrong
         *     song or version. `available` is false when there is no transcript or too little was heard.
         */
        get: operations["get_heard_lyrics_api_project__project_id__lyrics_heard_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/melody": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The pitch the song's singer holds, over time
         * @description The song's melody: one MIDI note number per frame of its vocals (`start` seconds in,
         *     then every `hop` seconds), null where nothing is sung, in the song's original key. `low`
         *     and `high` are the range to draw it in.
         *
         *     It is read from the lead part when the vocals have been split into lead and backing,
         *     else from the whole vocal stem (`source`), worked out on the first request and kept
         *     beside the stems until the vocals change. Vocals with nothing sung in them, or that
         *     cannot be read, answer with `detected: false`.
         */
        get: operations["song_melody_api_project__project_id__melody_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/metadata": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Update Project Metadata
         * @description Updates a project's title, artist, singer part names and/or the key set by hand.
         *
         *     Persists changes atomically to projects.json under PROJECTS_LOCK and
         *     refreshes the embedded YouTube metadata package if present.
         *
         *     A new title or artist is taken only from the nickname that made the song (`user`) or
         *     from the server's owner (403 otherwise); part names and the key are anybody's to set.
         */
        post: operations["update_project_metadata_api_project__project_id__metadata_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/mix": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Mix Audio */
        post: operations["mix_audio_api_project__project_id__mix_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/practice-vocal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The song's vocals alone, at a key
         * @description Where the song's vocals by themselves are served at `semitones` from the original key,
         *     making the file first when it is not there. Practice plays it beside the master, so send
         *     the key the master was mixed at.
         *
         *     At the original key on a server that streams WAVs, the answer is the vocal stem itself
         *     and nothing is made. Otherwise the file is kept with the song's cached mixes
         *     (`MIX_CACHE_PER_SONG`) and served in the master's format. Nothing is saved on the song.
         */
        post: operations["practice_vocal_api_project__project_id__practice_vocal_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/realign-line": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Realign One Line
         * @description Finds where one line is sung near its current timing and times its words. Nothing is
         *     saved: the studio applies the returned line as an undoable edit.
         */
        post: operations["realign_one_line_api_project__project_id__realign_line_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/realign-lyrics": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Realign Lyrics
         * @description Realigns project lyrics acoustically using existing vocal stem.
         *
         *     Takes custom lyrics (LRC or plain text), an LRCLIB re-fetch, or the studio's current
         *     ``lines`` to re-time, and aligns the words against the existing isolated vocal stem
         *     without re-running separation. Answered within the request by the fast DSP aligner, or
         *     with ``background: true`` queued as a job (202, ``sync_job`` on the project) that runs
         *     the server's configured aligner, neural when available.
         */
        post: operations["realign_lyrics_api_project__project_id__realign_lyrics_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/realign-lyrics/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Realignment */
        post: operations["cancel_realignment_api_project__project_id__realign_lyrics_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/recommend-key": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Recommend optimal pitch transposition for a target singer voice profile
         * @description Recommends an integer semitone transposition within [-12, +12] that optimizes
         *     the song's vocal peaks and median range into the singer's target voice range.
         */
        post: operations["recommend_key_api_project__project_id__recommend_key_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/render": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Render Video */
        post: operations["render_video_api_project__project_id__render_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/reseparate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Reseparate
         * @description Queues a re-separation; the song keeps its current stems until the new ones are ready.
         */
        post: operations["reseparate_api_project__project_id__reseparate_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/reseparate/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Reseparation */
        post: operations["cancel_reseparation_api_project__project_id__reseparate_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/retry-upload": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start a failed uploaded song again from the file the server kept
         * @description The upload is kept on the server once it is converted, so a song that failed later
         *     (the separation, a restart) does not have to be sent again. Answers 409 when the file is
         *     gone or the song is not a failed upload.
         */
        post: operations["retry_upload_api_project__project_id__retry_upload_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/sheet": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A song's chord and lyric sheet: sections, lines, each chord over its word
         * @description The sheet the sheet page draws (`/?sheet=<id>`): the song's lines in stanzas, each
         *     word with the chords that start on it, the breaks with the chords played through
         *     them, the key the sheet is written in and a capo that would give open shapes.
         */
        get: operations["get_project_sheet_api_project__project_id__sheet_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/song-loop": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Make Song Loop
         * @description Queues the song's loop: a looping background video of the scene in ``prompt``, or of
         *     one written from the lyrics. The loop the song has stays until the new one is ready.
         */
        post: operations["make_song_loop_api_project__project_id__song_loop_post"];
        /**
         * Remove Song Loop
         * @description Removes the song's loop; a stage or an export set to it shows the cover art again.
         */
        delete: operations["remove_song_loop_api_project__project_id__song_loop_delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/song-loop/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Song Loop */
        post: operations["cancel_song_loop_api_project__project_id__song_loop_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Project Status
         * @description The project's progress fields (STATUS_FIELDS), polled while a job runs.
         */
        get: operations["get_project_status_api_project__project_id__status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/vocal-range": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get project vocal range analysis with on-demand auto-backfill
         * @description Returns the project's vocal range analysis, analysing its vocal stem first (without
         *     re-separating) if it has none yet.
         */
        get: operations["get_vocal_range_api_project__project_id__vocal_range_get"];
        put?: never;
        /**
         * Force re-analysis of project vocal range
         * @description Forces re-analysis of the project's vocal stem and refreshes cached metadata.
         */
        post: operations["reanalyze_vocal_range_api_project__project_id__vocal_range_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/vocal-split": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Split Vocals
         * @description Queues a split of the song's vocal stem into parts; the song is unchanged until both
         *     parts are ready.
         */
        post: operations["split_vocals_api_project__project_id__vocal_split_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/vocal-split/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Cancel Vocal Split */
        post: operations["cancel_vocal_split_api_project__project_id__vocal_split_cancel_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/voice-parts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Voice Parts
         * @description Which part sings each line, judged by voice on the vocal stem (voice_parts): the
         *     studio's "By voice" duet assignment. Nothing is saved; the studio applies it as an
         *     edit. With one voice, or voices too alike, ``detected`` is false and no parts come.
         */
        get: operations["get_voice_parts_api_project__project_id__voice_parts_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/waveform": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Project Waveform
         * @description Loudness overview of the audio the studio plays (normalized 0-1 peaks).
         *
         *     Prefers the current master mix, then the instrumental stem, then the original upload;
         *     results are cached until the file changes.
         */
        get: operations["get_project_waveform_api_project__project_id__waveform_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/project/{project_id}/youtube-package": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get Youtube Package */
        get: operations["get_youtube_package_api_project__project_id__youtube_package_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List Projects */
        get: operations["list_projects_api_projects_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/render/warmup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Warm Up Render
         * @description Start a cloud CPU while the export options are chosen (RENDER_REMOTE=modal and
         *     RENDER_REMOTE_PREWARM on). The Export dialog calls this when it opens; the work happens
         *     after the response, and nothing happens when exports render here.
         */
        post: operations["warm_up_render_api_render_warmup_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Search YouTube uploads
         * @description YouTube uploads for the typed words, in YouTube's order: for a song the catalogs do
         *     not list, or a particular upload of one. A result that is already in the library
         *     carries its `project_id` and `project_status`.
         */
        post: operations["search_tracks_api_search_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/search/picks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Songs to start with
         * @description Songs for somebody who does not know what to sing, in three lists.
         *
         *     `ready`: up to five songs other people made here, the most favourited first, each with
         *     its `project_id`: they open at once. `standards`: a page of eight songs everybody knows,
         *     from the studio's own list, in an order that changes daily; `page` and `pages` say which
         *     page this is and how many there are. `popular`: Deezer's chart.
         *
         *     A standard and a chart song are shaped like a result of `POST /api/search/songs` and
         *     start the same way, with `POST /api/process` and their `url`; a standard also says
         *     whether it is a `duet`. A standard Deezer does not list, and every one when Deezer is
         *     not among `SONG_SEARCH_SOURCES` or does not answer, has an empty `url` and no artwork:
         *     search for it by its title and artist. `popular` is empty then.
         *
         *     Deezer is asked by this route alone, so nothing is sent there until somebody asks for
         *     the lists.
         */
        get: operations["song_picks_route_api_search_picks_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/search/songs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Search for songs by title, artist or both
         * @description Songs for the typed words, best first, from the music catalogs in
         *     `SONG_SEARCH_SOURCES` (Deezer and the iTunes Store by default). Misspellings are
         *     tolerated; `corrected` is the respelled query when one was searched as well. Start a
         *     result with `POST /api/process` and its `url`.
         *
         *     `sources` lists the catalogs that answered. When it is empty (none is configured, or
         *     none could be reached) `results` is empty too: search YouTube uploads with
         *     `POST /api/search` instead. A result that is already in the library carries its
         *     `project_id` and `project_status`.
         */
        post: operations["search_songs_api_search_songs_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/blocklist": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The artists and songs a venue does not take
         * @description The room's do-not-play list (`blocked`), by its words: each entry has an `id`, a
         *     `kind` (`artist` or `song`), the `words` as typed and when it was added (`added_at`,
         *     seconds since 1970). `limit` is how many entries a list takes. Guests never read it:
         *     what is on it is left out of what they are offered.
         */
        get: operations["read_blocklist_api_show_blocklist_get"];
        put?: never;
        /**
         * Put an artist or a song on the do-not-play list
         * @description Adds an artist or a song to the room's list. From then on a guest is not offered a
         *     karaoke video or a library song that matches it, cannot sign up for one and cannot ask
         *     for one; the host screen marks them and still takes them. One that is on the list
         *     already is answered as it is. Answers the `entry` and the whole list (`blocked`). 422
         *     for words with no letter or digit, 409 when the list is full, 507 on a full disk.
         */
        post: operations["add_to_blocklist_api_show_blocklist_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/blocklist/{entry_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Take an artist or a song off the do-not-play list
         * @description Removes an entry: guests are offered what it named again. Answers the list that is
         *     left (`blocked`). 404 for an entry that is not on the room's list, 507 on a full disk.
         */
        delete: operations["remove_from_blocklist_api_show_blocklist__entry_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/cheers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cheer the singer who is on, from the phone
         * @description A guest's phone sends the cheers tapped since it last did: `cheers` is how many of
         *     each kind (`heart`, `star`, `fire`, `note`), at most twelve in one request. They wait
         *     for the host screen, which shows them on the stage window; no name goes with them and
         *     nothing is kept. Answers how many were `taken`: 0 while the host screen is not
         *     collecting cheers (nobody is singing, or the host turned them off), and fewer than sent
         *     past a phone's share (fifteen in five seconds). 429 past an address's share of
         *     requests.
         */
        post: operations["guest_cheers_api_show_cheers_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/cheers/collect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * The cheers guests sent since the last ask
         * @description Asked by the room's host screen every second or two while a song is on stage. Answers
         *     the `cheers` guests tapped on their phones since it last asked, by kind (`heart`,
         *     `star`, `fire`, `note`; a kind nobody tapped is left out), and takes them off the
         *     server: the host screen passes them to the stage window. Asking is also what tells
         *     guests' phones that cheers are shown (`cheers` in `GET /api/show/line`). A screen that
         *     is not the room's host is answered none, and its asking counts for nothing.
         */
        post: operations["collect_show_cheers_api_show_cheers_collect_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/guest-requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ask for a song, from the phone
         * @description A guest asks for a song they could not find. It joins the list the host files to
         *     (`GET /api/show/requests`), under the night's name, for the owner to make later; nothing
         *     is made by itself and nothing joins the queue. Answers the `song` as it was kept and how
         *     many times it has been asked for (`count`). 422 without a song, 409 when the list has no
         *     room left for guests or the song is one the venue does not take (its do-not-play list),
         *     429 past a phone's or an address's share, 507 on a full disk.
         */
        post: operations["guest_request_song_api_show_guest_requests_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The nights a room's shows have sung
         * @description What the room's shows have sung, written down song by song as the host screen's saves
         *     say each was sung. `nights`, the latest first: each an `id`, the night's `title`, when
         *     its first and last songs ended (`started_at`, `ended_at`, seconds since 1970) and how
         *     many `songs` and `singers` it had. `singers`, whoever sang last first: each a `name`, how
         *     many `songs` they have sung here and when last (`last_at`). `most_sung`, the songs sung
         *     twice or more, the most sung first, twenty at most: each a `title` (and a library song's
         *     `artist`), its `kind`, how many `times` it was sung, by how many `singers`, and when last
         *     (`last_at`); karaoke videos of one song count as that song, and it is named as the one
         *     sung to most. Guests never read this (see `GET /api/show/sung-here`).
         */
        get: operations["read_show_history_api_show_history_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/history/nights/{night_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The songs of one night
         * @description One night of the room's history (`night`): what `GET /api/show/history` says of it,
         *     and its `songs` in the order they were sung, each a `singer`, the song's `title` and
         *     `artist`, its `kind` (`library` or `youtube`) and when it ended (`at`). 404 for a night
         *     the room does not have.
         */
        get: operations["read_show_history_night_api_show_history_nights__night_id__get"];
        put?: never;
        post?: never;
        /**
         * Take a night out of the history
         * @description Removes a night and its songs from the room's history: a trial run, or one somebody
         *     asks not to be kept. The studio's own: a show sign-in cannot. Answers what is left, as
         *     `GET /api/show/history` does. 404 for a night the room does not have, 507 on a full
         *     disk.
         */
        delete: operations["remove_show_history_night_api_show_history_nights__night_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/history/singer": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What a singer has sung here before
         * @description The songs somebody of this name has sung in the room, each once, the one sung last
         *     first (capitals and spacing of the name do not count): `singer` is the name as last
         *     written, "" for somebody who has not sung here, and `songs` are each a `source` (what a
         *     queue entry sings, ready to be added again), how many `times` and when last (`last_at`).
         *     A library song is told as the library has it now, and is `gone` when it has left it; a
         *     video carries the host's `mark` (`like` or `dislike`) when it has one.
         */
        get: operations["read_singer_history_api_show_history_singer_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/host": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * A host screen says it is there
         * @description Sent every few seconds by the screen that runs the show. It is the host while it keeps
         *     saying so; `take` takes the show from the screen that has it. Answers whether this
         *     screen is the host (`host_here`), the night's revision, the sign-up settings, the
         *     sign-ups waiting to be collected (`inbox`), the ids of the ones their singers took
         *     back (`cancels`), which the host screen takes off its queue, and what singers asked to
         *     change about their own songs from their phones (`changes`: each an `id`, the queue
         *     `entry` it is for and its `kind`, `song` with the new `source` or `later` for one place
         *     back), which the host screen does to its queue.
         *
         *     It is also how a phone runs the show (`GET /api/show/remote`). The host screen says what
         *     its player is doing (`status`) and which of the phone's commands it has carried out
         *     (`ran`); the answer says whether a remote is there (`remote`: the screen then says it is
         *     there every second) and hands over the `commands` still to carry out, the oldest first.
         *     A screen that is not the host is handed none.
         */
        post: operations["show_host_api_show_host_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/line": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The line, as a guest sees it
         * @description The night's name and `theme`, whether sign-up is `open`, who is on (`now`), who is `waiting` in
         *     order (each a `singer` and a song `title`; `yours` for this phone's own, which carry
         *     their `id`, whether they are `leaving`, the song they are `changing` to, whether they
         *     move one place `later`, and while the show is moving a rough `wait` in seconds), this phone's
         *     sign-ups the host has not collected yet (`pending`), how many songs a phone may have
         *     waiting (`limit`), whether it is a first-timers night (`first_timers`: a sign-up may then
         *     say `first`), how many songs of the queue have been sung (`sung`), whether the
         *     phone may cheer the singer who is on (`cheers`, see `POST /api/show/cheers`), and
         *     whether it loves the song on stage (`now.loved`) or, when the song is its own, how many
         *     people do (`now.loves`; see `POST /api/show/loves`). Needs the venue's code in
         *     `X-Join-Code`.
         */
        get: operations["show_line_api_show_line_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/loves": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The songs a guest loved
         * @description The songs this phone loved in the room, tonight's and other nights', once they were
         *     sung: `songs`, the one sung last first, fifty at most, each its `id` (what
         *     `DELETE /api/show/loves/{id}` takes the love back by), the `singer` (a duet or a group by
         *     all its names), the song's `title`, `artist` and `kind` (`library` or `youtube`), when
         *     it ended (`at`) and the name of the `night` it was sung on. 429 past a phone's or an address's share.
         */
        get: operations["guest_loves_api_show_loves_get"];
        put?: never;
        /**
         * Love the song on stage, from the phone
         * @description This phone loves the song somebody is singing now, or takes its love back
         *     (`loved: false`). A phone loves a song once; the singer is told how many people loved
         *     it (`now.loves` in the line their phone reads, and `loves` in their setlist), never who.
         *     Answers the line, as `GET /api/show/line` does, whose `now.loved` says whether this phone
         *     loves the song on stage. 409 while nobody is singing, and for the phone that signed the
         *     song up. 429 past a phone's or an address's share, 507 on a full disk.
         */
        post: operations["guest_love_api_show_loves_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/loves/{love_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Take a love back, from the phone
         * @description Takes back this phone's love of a song its list names (`GET /api/show/loves`).
         *     Answers the list as it is now. Taking back a love the phone does not have changes
         *     nothing. 429 past a phone's or an address's share, 507 on a full disk.
         */
        delete: operations["guest_unlove_api_show_loves__love_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A room's house music
         * @description The songs the room plays while nobody is singing (`tracks`, in the order they were
         *     added): each has an `id`, a `title`, an `artist`, a `duration` in seconds or null, and
         *     where its copy stands: `status` is `ready` (with the `url` to play), `fetching` (with
         *     `progress`), `failed` (with `error`) or `missing`. `closing` is the id of the song played
         *     when the credits roll, or null. `walkups` are the songs singers walk up to, one a
         *     singer: each is a song like those of the list, with the `singer` it is for. `limit` is
         *     how many songs a list takes, and `downloads` whether this server keeps copies at all.
         */
        get: operations["read_show_music_api_show_music_get"];
        put?: never;
        /**
         * Add a song to the house music
         * @description Puts a song on the room's list and starts finding its recording in the background:
         *     read `GET /api/show/music` until its `status` is `ready` or `failed`. A song that is on
         *     the list already is answered as it is. Answers the `track` and the whole list. 422
         *     without a title or for a recording over twenty minutes, 409 when the list is full or
         *     this server keeps no copies, 507 on a full disk.
         */
        post: operations["add_show_music_api_show_music_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add a playlist's songs to the house music
         * @description Puts up to 200 songs on the room's list in one go, in their order, and starts
         *     finding their recordings, one after another: read `GET /api/show/music` to see them
         *     arrive. Answers how many were `added`, how many the list had `already`, how many were
         *     `left_out` (the list was full, or the entry is longer than twenty minutes), and the
         *     whole list. 409 when this server keeps no copies, 507 on a full disk.
         */
        post: operations["add_all_show_music_api_show_music_all_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/audio/{video_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The server's copy of a house music song
         * @description The sound kept for a song of a house music list, as the `url` of a `ready` track names
         *     it (ranges are served, so the player can pick up part-way). 404 when there is none.
         */
        get: operations["show_music_audio_api_show_music_audio__video_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/closing": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Choose the song the credits roll to
         * @description Makes a song of the room's list its closing song, which the host screen plays from the
         *     top when the credits roll; `track` null leaves the room without one. Answers the list.
         *     404 for a song that is not on the room's list, 507 on a full disk.
         */
        put: operations["set_show_music_closing_api_show_music_closing_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Songs to add to the house music
         * @description Songs for the typed words, best first, from the music catalogs the studio's own song
         *     search asks: each has a `title`, an `artist`, an `album`, a `year`, a `duration`, whether
         *     it is `explicit`, and `listed` when the room's list has it already. `sources` lists the
         *     catalogs that answered; when it is empty there are no `results`. `playlist` is null.
         *
         *     The link of a public Spotify playlist instead of words lists that playlist's songs, in
         *     its order (Spotify gives its first hundred): `playlist` is then `{name, more}`, `more`
         *     when the playlist may hold songs past the ones listed, and `sources` is `["spotify"]`.
         *
         *     422 without a letter or digit and for a link that is not a playlist's, 404 for a
         *     playlist that cannot be read (a private one), 502 when the search itself fails or
         *     Spotify does not answer.
         */
        post: operations["search_show_music_api_show_music_search_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/walkups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Choose a singer's walk-up song
         * @description Makes a song the walk-up song of a singer in the room (`{room, singer, title, artist,
         *     duration?}`), in place of the one they had, and starts finding its recording: the host
         *     screen plays it while that singer comes up. A singer is known by name, capitals and
         *     spacing aside, as the queue knows them. Answers the list, whose `walkups` have the song
         *     with its `singer` and where its copy stands, like a song of the list. 422 without a
         *     singer or a title and for a recording over twenty minutes, 409 when this server keeps
         *     no copies, 507 on a full disk.
         */
        put: operations["set_show_walkup_api_show_music_walkups_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/walkups/{track_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Take a singer's walk-up song away
         * @description Leaves the singer without a walk-up song, and removes the server's copy of it.
         *     Answers the list. 404 for a walk-up song the room does not have, 507 on a full disk.
         */
        delete: operations["remove_show_walkup_api_show_music_walkups__track_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/{track_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Take a song off the house music
         * @description Removes a song, and the server's copy of it. Answers the list that is left. 404 for a
         *     song that is not on the room's list, 507 on a full disk.
         */
        delete: operations["remove_show_music_api_show_music__track_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/{track_id}/another": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Find another recording of a house music song
         * @description Turns down the recording the song has (the wrong version of it) and looks for
         *     another: the copy goes, and the song is `fetching` until the next one is kept. When
         *     there is no other it is `failed`, and fetching it again brings the first one back.
         *     Answers the list. 404 for a song that is not on the room's list, 409 for a song that
         *     has no recording yet and when this server keeps no copies, 507 on a full disk.
         */
        post: operations["another_show_music_api_show_music__track_id__another_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/music/{track_id}/fetch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Fetch a house music song again
         * @description Looks for the song's recording again, after a fetch that failed or one the server did
         *     not finish. A song that has its copy, or is being fetched, starts nothing. Answers the
         *     list. 404 for a song that is not on the room's list, 409 when this server keeps no
         *     copies.
         */
        post: operations["fetch_show_music_api_show_music__track_id__fetch_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/night": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The night as the host screen last saved it
         * @description The queue, the night's name, its `theme` ("" for none), whether singers take
         *     turns, what the roulette's `wheel` holds and the sign-up settings, with the revision they were saved at (`rev`), the sign-ups waiting to be collected (`inbox`),
         *     whether a host screen is there (`host_on`) and whether it is the one asking
         *     (`host_here`).
         */
        get: operations["read_show_night_api_show_night_get"];
        /**
         * Save the night from the host screen
         * @description Saves the queue, the night's name, its `theme` and its settings on top of revision
         *     `rev`, and answers the night with its new revision. 409 with `reason: "host"` when another screen
         *     runs the show and `reason: "revision"` when `rev` is not the latest, each with the night
         *     as it is; 507 on a full disk.
         */
        put: operations["save_show_night_api_show_night_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/ready": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What a host can check before the doors open
         * @description Disk room, whether copies of videos are kept, and the address this request came
         *     from, for the host screen's check before a night. A show sign-in may ask.
         */
        get: operations["show_ready_api_show_ready_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/remote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The night and its player, for the host's phone
         * @description What a remote shows (`/?remote=1`, the host's phone at the bar): the night as the host
         *     screen last saved it (`title`, `theme`, `turns`, `wheel`, `queue`, `signup`, the `inbox` of
         *     sign-ups waiting, `rev`), whether a host screen is there (`host_on`), what that screen
         *     last said of its player (`status`: the `entry` on stage, whether it is `playing`,
         *     `loading` or being counted in (`counting`), its `time` and `duration`, the `volume`,
         *     whether a `stage` window is open, what stands in the song's way (`trouble`), the place a
         *     cut-off song would `resume` from, the `shout`-out that is up, and the `age` of all that
         *     in seconds; null when no host screen has said anything lately) and the ids of this
         *     room's commands the host screen has not carried out yet (`waiting`). Reading it is what
         *     tells the host screen a remote is there. It changes nothing of the night.
         */
        get: operations["read_show_remote_api_show_remote_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/remote/commands": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Ask the host screen to do something
         * @description Leaves a command for the room's host screen, which collects it with its next
         *     heartbeat (within about a second while a remote is there) and carries it out as if its
         *     own button had been pressed: `play`, `pause`, `restart`, `retry`; `start` an `entry`
         *     (with `resume`, from where its song was cut off), `end` or `skip` the one on stage,
         *     `spin` the roulette's wheel for the singer who is up; `add` a singer (`entry` is the new
         *     entry's id, with the `singer`, the `source` and a `roulette` when the wheel drew it),
         *     `take-off`, `recall` (with `head`, as the next to sing), `again`, `move` an `entry`
         *     beside an `anchor` (`after` it, else ahead of it), `hold` (`on`: a waiting singer who
         *     is not there keeps their place, or is back), `clear-finished`; `signup-add` and
         *     `signup-turn-away` a sign-up from the inbox; `volume`; `signup` and `turns` (`on`);
         *     `wheel` (what the roulette's `wheel` holds: `videos`, `library` or `both`);
         *     `shout` (`text`, `confetti`) and `shout-down`. The server checks only that a command is
         *     well formed: the host screen decides, and one that no longer fits (a singer who has
         *     been started meanwhile) does nothing. `id` is the remote's name for the command: sent
         *     twice, it is carried out once. Answers the ids `waiting`. 409 when no host screen is
         *     there, or when the one that is has stopped collecting; 422 for a command that lacks what
         *     its name needs.
         */
        post: operations["send_show_remote_command_api_show_remote_commands_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/requests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The songs a show asked for
         * @description The songs hosts could not find, waiting for the owner to make them, the latest asked
         *     for first: each has an `id`, the `song` as typed, the `singers` who asked, the `show` it
         *     was last asked at, how many times it was asked for (`count`) and when it last was
         *     (`requested_at`, seconds since 1970).
         */
        get: operations["song_requests_api_show_requests_get"];
        put?: never;
        /**
         * Ask for a song the show could not find
         * @description Files a request for a song, for the owner to make later; nothing is made by itself.
         *     A song already asked for is counted once more. Answers the `request` and the whole list
         *     (`requests`). 422 without a song, 409 when the list is full, 507 on a full disk.
         */
        post: operations["request_song_api_show_requests_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/requests/{request_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Take a song off the request list
         * @description Removes a request, once its song is made or will not be. The studio's own: a show
         *     sign-in cannot. Answers the list that is left. 404 for a request that is not there.
         */
        delete: operations["remove_song_request_api_show_requests__request_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/roulette": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Draw a song for a singer who lets the wheel pick
         * @description Karaoke roulette: draws a song for a singer of the room's night, for the host screen
         *     to queue without telling anybody which (see `services/show_roulette`). The wheel holds
         *     what `wheel` says: the studio's list of songs everybody knows, each sung to a karaoke
         *     video found on YouTube (`videos`, and what it holds when `wheel` is left out), the
         *     library's finished songs (`library`), or `both` with even odds between the two; never a
         *     song or an artist on the room's do-not-play list, and never one of `exclude`, the keys
         *     of what tonight's queue already holds. Answers the song's `key`, the `song` as the wheel
         *     names it (`title`, `artist`), the queue `source` that sings it and the `reel`, a few
         *     songs the wheel passes before it stops. It changes nothing on the server. 409 when no
         *     song is left to draw; 502 when no karaoke video was found for the songs tried and the
         *     wheel has no library song to draw instead.
         */
        post: operations["draw_roulette_song_api_show_roulette_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Karaoke videos for a guest
         * @description Karaoke videos on YouTube for the typed song, as the host screen finds them (see
         *     `POST /api/show/videos/search`, which answers the same `results`); `more` lists twice as
         *     many. Videos of what the venue does not take (its do-not-play list) are left out, and
         *     `blocked` names what the search ran into, each a `kind` (`artist` or `song`) and its
         *     `words`: the entries those videos, or the typed words, matched. A phone and an address
         *     may each search only so often.
         */
        post: operations["guest_search_api_show_search_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/setlist": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What a guest sang tonight, for their setlist
         * @description The songs one singer sang tonight, in the order they sang them: what a guest's phone
         *     draws their setlist from, a picture to keep or share. `night` is null when nothing has
         *     been sung tonight, else the night's `title` and when its first and last songs ended
         *     (`started_at`, `ended_at`, seconds since 1970). `songs` are the ones sung from this
         *     phone's sign-ups and, with `name`, the ones sung under that name (capitals and spacing do
         *     not count: a singer who signed up on a paper slip has no phone to be found by), each a
         *     `title`, an `artist` (a video's is its channel), its `kind`, when it ended (`at`) and how
         *     many people loved it (`loves`, see `POST /api/show/loves`). `singer` is the name the
         *     last of them was sung under, and `by_name` how many of tonight's songs were sung under
         *     `name` (0: nobody was called that tonight).
         *
         *     Tonight is the night the host screen is running, until it starts a new one or twelve
         *     hours pass without a song. A name finds nothing of another night: what it finds was sung
         *     to the room and stood in the line every phone is shown. A phone and an address may each
         *     ask only so often.
         */
        get: operations["guest_setlist_api_show_setlist_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/signups": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sign up for a song from a phone
         * @description Leaves a guest's name and song for the host screen to collect; the host adds it to
         *     the queue. On a first-timers night `first: true` says it is their first time singing
         *     here. Answers the `signup` (its `id`, `singer` and song `title`) and the `line` as
         *     it stands for this phone. `request` is the phone's own name for the sign-up: sent again
         *     while that sign-up stands, it answers the same one and adds nothing. 403 while sign-up is
         *     closed, 409 when this phone has its share of songs waiting, too many sign-ups wait for the
         *     host, or the song is one the venue does not take (its do-not-play list; the detail names
         *     the artist or the song), 404 for a song that is gone. Also 409 when somebody else sings
         *     under the name tonight (the host's queue, another phone, a song already sung): the body
         *     then holds `name_taken`, the name as tonight writes it, and nothing is saved; `same:
         *     true` says it is this guest.
         */
        post: operations["guest_sign_up_api_show_signups_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/signups/taken": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Sign-ups the host has dealt with
         * @description The host screen has put these sign-ups in its queue or turned them away (`ids`: they
         *     leave the inbox), and has learned that these were taken back by their singer (`heard`:
         *     they leave `cancels`; the ids of the `changes` it has dealt with go there too). Answers
         *     the `inbox` that is left. `away` names the ones of `ids` the host turned away: the
         *     phone each came from is told so in its line (`gone`), as it is of a song the host takes
         *     off the queue or that a new night clears. 409 when another screen runs the show.
         */
        post: operations["take_show_signups_api_show_signups_taken_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/signups/{signup_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Sing another song, from the phone
         * @description A guest sings another song in the place a sign-up of their own holds. One the host has
         *     not collected gets the song at once; one in the queue is changed by the host screen
         *     within seconds, and names the song it is `changing` to in the line until then (the host
         *     can put the old song back). Answers the `line` as it stands for this phone. 404 for a
         *     song this phone has not got waiting or a song that is gone, 409 for the one being sung
         *     and for a song the venue does not take (its do-not-play list).
         */
        put: operations["guest_change_song_api_show_signups__signup_id__put"];
        post?: never;
        /**
         * Take a sign-up back, from the phone
         * @description A guest takes back a song of their own. One the host has not collected is gone at
         *     once; one in the queue is taken off by the host screen within seconds, and is `leaving`
         *     in the line until then (the host can put it back). Answers the `line` as it stands for
         *     this phone. 404 for a song this phone has not got waiting, 409 for the one being sung.
         */
        delete: operations["guest_take_back_api_show_signups__signup_id__delete"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/signups/{signup_id}/later": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Let the next singer go first
         * @description A guest who is not ready lets the singer behind them go first: their song moves one
         *     place back, once the host screen has moved it (within seconds; `later` in the line
         *     until then, and the host can move it back). Answers the `line` as it stands for this
         *     phone. 404 for a song this phone has not got in the line, 409 for the one being sung
         *     and for the last song in the line.
         */
        post: operations["guest_go_later_api_show_signups__signup_id__later_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/songs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The venue's own songs, for a guest
         * @description The finished songs of the library: `id`, `title`, `artist` and `duration` of each, by
         *     title. Nothing else of a song, and nothing about who made it. A song on the venue's
         *     do-not-play list, or by an artist on it, is left out.
         */
        get: operations["show_songs_api_show_songs_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What a room's shows have sung
         * @description The room's numbers for the host screen's stats page, over the last `days` nights: how
         *     many `songs` were sung by how many `singers` on how many `nights`, how many were signed
         *     up for `from_phones`, how many were `library` songs and how many karaoke `videos`, the
         *     songs sung most (`top_songs`: `title`, `artist`, `count`, `singers`), the singers who
         *     sang most (`top_singers`: `singer`, `songs`, `nights`), the songs guests loved most
         *     (`top_loved`: `singer`, `title`, `artist`, `loves`, `sung_at`) and each night by itself
         *     (`by_night`: `day`, `name`, `songs`, `singers`, the latest first). `since` is when the
         *     first song was counted here, null when none has been. A night is a day that starts at
         *     six in the morning by the asker's clock (`tz`), so a show that runs past midnight is
         *     one night. A song counts once its singer has finished it; one that was skipped does
         *     not. Guests never read it.
         */
        get: operations["read_show_stats_api_show_stats_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/sung-here": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * What a guest's phone, and the room, sang before
         * @description Songs to sign up for without a search. `yours`: what was sung here from this phone's
         *     sign-ups on other nights and this one, each song once, the one sung last first, with its
         *     `source` (what a sign-up sends), how many `times` and when last (`last_at`). `most`: the
         *     songs this room sings most, the most sung first, ten at most, each a `source` (the video
         *     or library song it was sung to most) and how many `times`; never who sang them, and
         *     without the songs in `yours`. Neither lists a library song that has left the library, a
         *     video a host disliked, or what the venue does not take (its do-not-play list). Nothing of
         *     what the host typed in is in `yours`: a phone is shown its own sign-ups only.
         */
        get: operations["guest_sung_here_api_show_sung_here_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/videos/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Karaoke videos for a typed song
         * @description Karaoke videos on YouTube for the typed song ("karaoke" is added to the words), for
         *     the host screen's Add a singer: `results`, each an `id`, `title`, `artist` (the channel,
         *     "" when YouTube did not name it), `duration`, `thumbnail`, `views`, whether its title or
         *     channel calls it `karaoke`, and `notes`, the few words its title says about the version
         *     ("Lower key", "Piano", "One part of a duet"). Videos not called karaoke come last;
         *     recordings over twenty minutes are left out. `more` lists twice as many. 502 when
         *     YouTube could not be searched.
         */
        post: operations["search_show_videos_api_show_videos_search_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/videos/{video_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Whether a karaoke video can play on stage
         * @description Whether YouTube's embedded player plays the video (`embeddable`: true, false when its
         *     uploader turned embedding off, null when YouTube could not be asked), and where the
         *     server's own copy of it stands: `status` is `none`, `fetching` (with `progress`),
         *     `ready` (with the `url` to play) or `failed` (with `error`). `downloads` says whether
         *     this server keeps copies at all.
         */
        get: operations["show_video_api_show_videos__video_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/videos/{video_id}/fetch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Keep a copy of a karaoke video that cannot be embedded
         * @description Downloads the video in the background so the stage can play it as a file. Answers like
         *     `GET /api/show/videos/{video_id}`; poll that until `status` is `ready` or `failed`. A
         *     video that has a copy, or is being fetched, starts nothing.
         */
        post: operations["fetch_show_video_api_show_videos__video_id__fetch_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/videos/{video_id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * The server's copy of a karaoke video
         * @description The MP4 kept for a video (ranges are served, so the stage can seek). 404 until
         *     `status` is `ready`.
         */
        get: operations["show_video_file_api_show_videos__video_id__file_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/show/videos/{video_id}/mark": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Like or dislike a karaoke video
         * @description A host's verdict on a video, for this studio: `mark` is `like` (it is listed first
         *     the next time its song is searched for), `dislike` (listed last on the host screen, and
         *     not shown to guests) or null, which takes the mark off. `title` and `channel` are kept
         *     with it. Answers `here`, what is now remembered of the video (`plays`, `last_played`,
         *     `mark`), or null when that is nothing. 409 when as many videos are marked as are kept,
         *     507 on a full disk.
         */
        put: operations["mark_show_video_api_show_videos__video_id__mark_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/system/update": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Check for or start an update */
        post: operations["system_update_action"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/upload-audio": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upload Audio Track */
        post: operations["upload_audio_track_api_upload_audio_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/upload-background": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upload Background */
        post: operations["upload_background_api_upload_background_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/upload-instrumental": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upload Instrumental */
        post: operations["upload_instrumental_api_upload_instrumental_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/upload-track": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upload Audio Track */
        post: operations["upload_audio_track_api_upload_track_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/whats-new": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Whats New Notes
         * @description Release notes from CHANGELOG.md, for the studio's What's new page and banner.
         */
        get: operations["whats_new_notes_api_whats_new_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/youtube/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Youtube Status
         * @description Whether YouTube downloads and searches are failing here now, so the home screen can
         *     point to an uploaded file or the demo song before somebody pastes a link that will fail.
         */
        get: operations["youtube_status_api_youtube_status_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** AdminLoginRequest */
        AdminLoginRequest: {
            /**
             * Password
             * @description The server's admin passphrase
             */
            password: string;
        };
        /** AdminSettingsUpdate */
        AdminSettingsUpdate: {
            /**
             * Values
             * @description Changes by setting id: the value to save, or null to forget the saved one
             */
            values: {
                [key: string]: unknown;
            };
        };
        /** AlbumSongPick */
        AlbumSongPick: {
            /**
             * Number
             * @description The song's number on the album
             */
            number: number;
            /**
             * Title
             * @description The song's name, when the one found is wrong or a stand-in (Track 3)
             */
            title?: string | null;
        };
        /** AlbumSongsRequest */
        AlbumSongsRequest: {
            /**
             * Artist
             * @description The album's artist, when the one found is wrong
             */
            artist?: string | null;
            /** Created By */
            created_by?: string | null;
            /**
             * Separation Quality
             * @description Stem separation preset for the songs (the album's, else the server default)
             */
            separation_quality?: string | null;
            /**
             * Songs
             * @description The songs of the album to make
             */
            songs: components["schemas"]["AlbumSongPick"][];
        };
        /** AlbumWholeRequest */
        AlbumWholeRequest: {
            /** Separation Quality */
            separation_quality?: string | null;
        };
        /** ApiTokenCreate */
        ApiTokenCreate: {
            /**
             * Name
             * @description Who the token is for, e.g. tesla
             */
            name: string;
            /**
             * Scopes
             * @description requests:write and requests:read; both if unset
             */
            scopes?: string[] | null;
        };
        /** Body_upload_audio_track_api_upload_audio_post */
        Body_upload_audio_track_api_upload_audio_post: {
            /** Artist */
            artist?: string | null;
            /** Created By */
            created_by?: string | null;
            /** Custom Lyrics */
            custom_lyrics?: string | null;
            /**
             * File
             * Format: binary
             */
            file: string;
            /** Separation Quality */
            separation_quality?: string | null;
            /** Title */
            title?: string | null;
        };
        /** Body_upload_audio_track_api_upload_track_post */
        Body_upload_audio_track_api_upload_track_post: {
            /** Artist */
            artist?: string | null;
            /** Created By */
            created_by?: string | null;
            /** Custom Lyrics */
            custom_lyrics?: string | null;
            /**
             * File
             * Format: binary
             */
            file: string;
            /** Separation Quality */
            separation_quality?: string | null;
            /** Title */
            title?: string | null;
        };
        /** Body_upload_background_api_upload_background_post */
        Body_upload_background_api_upload_background_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
        };
        /** Body_upload_instrumental_api_upload_instrumental_post */
        Body_upload_instrumental_api_upload_instrumental_post: {
            /**
             * File
             * Format: binary
             */
            file: string;
            /** Project Id */
            project_id: string;
        };
        /**
         * ChordSegmentSchema
         * @description Timecoded musical chord segment with interval boundary validation.
         */
        ChordSegmentSchema: {
            /**
             * Chord
             * @description Chord symbol: root + quality (e.g. 'C', 'Am', 'G7', 'Cmaj7', 'Dm7', 'N', 'C/G')
             */
            chord: string;
            /**
             * Confidence
             * @description Optional detection confidence score between 0.0 and 1.0
             */
            confidence?: number | null;
            /**
             * End
             * @description Chord segment end time in seconds (strictly greater than start)
             */
            end: number;
            /**
             * Id
             * @description Optional unique identifier for the chord cue (e.g. 'c1', 'chord-0')
             */
            id?: string | null;
            /**
             * Start
             * @description Chord segment start time in seconds (non-negative finite float)
             */
            start: number;
        };
        /**
         * ChordsUpdateRequest
         * @description Request payload for updating project chord progression segments.
         */
        ChordsUpdateRequest: {
            /**
             * Chords
             * @description List of timecoded chord segments to persist
             */
            chords?: components["schemas"]["ChordSegmentSchema"][];
            /**
             * Rev
             * @description The chords revision this save was made from. A stale revision is refused
             */
            rev?: number | null;
        };
        /**
         * ClientErrorRequest
         * @description A browser-side failure the page reports. No cookies and no personal data.
         */
        ClientErrorRequest: {
            /**
             * Browser
             * @default
             */
            browser?: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "error" | "rejection" | "boundary" | "video";
            /** Message */
            message: string;
            /**
             * Screen
             * @default studio
             */
            screen?: string;
            /**
             * Version
             * @default
             */
            version?: string;
        };
        /** FavoriteRequest */
        FavoriteRequest: {
            /**
             * Favorite
             * @description True keeps the song among the favourites, false drops it
             * @default true
             */
            favorite?: boolean;
            /**
             * User
             * @description The nickname whose favourites change (the one songs are made under)
             */
            user: string;
        };
        /**
         * FeedbackRequest
         * @description A note somebody sends from Help or a failure notice.
         */
        FeedbackRequest: {
            /**
             * Browser
             * @default
             */
            browser?: string;
            /**
             * Kind
             * @default feedback
             * @enum {string}
             */
            kind?: "feedback" | "problem";
            /** Message */
            message: string;
            /**
             * Note
             * @default
             */
            note?: string;
            /**
             * Screen
             * @default studio
             */
            screen?: string;
            /**
             * Version
             * @default
             */
            version?: string;
        };
        /** HTTPValidationError */
        HTTPValidationError: {
            /** Detail */
            detail?: components["schemas"]["ValidationError"][];
        };
        /** KaraokeRequestChoice */
        KaraokeRequestChoice: {
            /**
             * Index
             * @description The candidate's place in the list, from 0
             */
            index?: number | null;
            /**
             * Url
             * @description The candidate's source url
             */
            url?: string | null;
        };
        /**
         * KaraokeRequestCreate
         * @description A song asked for in plain language, for a bot or a hotkey.
         */
        KaraokeRequestCreate: {
            /**
             * Artist
             * @description Artist, if known
             */
            artist?: string | null;
            /**
             * Callback Url
             * @description http(s) address POSTed when the request finishes or fails
             */
            callback_url?: string | null;
            /** Created By */
            created_by?: string | null;
            /**
             * Duet
             * @description Noted on the request. Split the voices in the studio after the song is ready
             */
            duet?: boolean | null;
            /**
             * Key Shift
             * @description Same as semitones
             */
            key_shift?: number | null;
            /**
             * Lyrics
             * @description Optional plain or LRC lyrics
             */
            lyrics?: string | null;
            /**
             * Make Video
             * @description When true, render a 16:9 video after the song is ready so the MP4 link works
             * @default true
             */
            make_video?: boolean;
            /**
             * On Ambiguous
             * @description pick takes the best match; ask returns candidates when two songs are close
             * @default pick
             * @enum {string}
             */
            on_ambiguous?: "pick" | "ask";
            /**
             * Semitones
             * @description Key shift in semitones, applied when the song is ready
             */
            semitones?: number | null;
            /**
             * Separation Quality
             * @description fast, balanced or best; the server default if unset
             */
            separation_quality?: string | null;
            /**
             * Source Url
             * @description A song link to use instead of searching
             */
            source_url?: string | null;
            /**
             * Tempo
             * @description Must be 1 or unset: the studio changes key without changing tempo
             */
            tempo?: number | null;
            /**
             * Text
             * @description The request as spoken or typed, e.g. "Mr. Brightside by the Killers, down a whole step" or "make me Dancing Queen"
             */
            text?: string | null;
            /**
             * Title
             * @description Song title, if known
             */
            title?: string | null;
        };
        /**
         * KeyRecommendationRequest
         * @description Request payload for smart key recommendation.
         */
        KeyRecommendationRequest: {
            /**
             * Custom High Note
             * @description Optional custom highest note in Scientific Pitch Notation (e.g. 'C5', 'A4')
             */
            custom_high_note?: string | null;
            /**
             * Custom Low Note
             * @description Optional custom lowest note in Scientific Pitch Notation (e.g. 'C3', 'F#2')
             */
            custom_low_note?: string | null;
            /**
             * Target Voice Preset
             * @description Target voice type preset ('Bass', 'Baritone', 'Tenor', 'Alto', 'Mezzo-Soprano', 'Soprano')
             */
            target_voice_preset?: string | null;
        };
        /**
         * KeyRecommendationResponse
         * @description Result payload from the smart key recommendation optimizer.
         */
        KeyRecommendationResponse: {
            /**
             * Cost
             * @description Optimization cost penalty score (lower is better, 0 is ideal fit)
             * @default 0
             */
            cost: number;
            /**
             * Is In Range
             * @description True if transposed vocal range fits within target singer bounds
             * @default true
             */
            is_in_range: boolean;
            /**
             * Original Key
             * @description Original detected musical key of the vocal track
             */
            original_key: string | null;
            /**
             * Projected High Note
             * @description Projected highest note in SPN after transposition
             */
            projected_high_note: string | null;
            /**
             * Projected Key
             * @description Projected musical key after semitone transposition
             */
            projected_key: string;
            /**
             * Projected Low Note
             * @description Projected lowest note in SPN after transposition
             */
            projected_low_note: string | null;
            /**
             * Recommended Semitones
             * @description Recommended pitch shift in semitones (-12 to +12)
             */
            recommended_semitones: number;
            /**
             * Target Preset
             * @description Echoed voice preset used for recommendation, if applicable
             */
            target_preset: string | null;
        };
        /** LoginRequest */
        LoginRequest: {
            /**
             * Password
             * @description Studio password
             */
            password: string;
            /**
             * Username
             * @default Friend
             */
            username?: string | null;
        };
        /** LyricLineSchema */
        LyricLineSchema: {
            /**
             * Added
             * @description Set on a line the server added: 'repeat' for one of the song's own lines the lyric file left out where it is sung again, 'heard' for words the lyrics never held, written as they were heard
             */
            added?: ("repeat" | "heard") | null;
            /**
             * Align Method
             * @description How the line was timed (neural, DSP, from the lyrics, fallback, by hand)
             */
            align_method?: ("ctc" | "dsp" | "lrc" | "fallback" | "manual") | null;
            /**
             * Confidence
             * @description How well the vocal stem supports this line's timing (0-1), when measured
             */
            confidence?: number | null;
            /**
             * End Time
             * @description Line end time in seconds (non-negative)
             */
            end_time: number;
            /**
             * Id
             * @description Optional line ID
             */
            id?: number | null;
            /**
             * Reviewed
             * @description Set when somebody marked a flagged line as looking right: the studio's signature of the line as it was then (utils/lineReview). Its review flags stay off while the line still matches; any change to its words or timing brings them back
             */
            reviewed?: string | null;
            /**
             * Romaji
             * @description The romanization of a CJK line, shown under it and used to time it
             */
            romaji?: string | null;
            /**
             * Singer
             * @description Singer part assignment: 'singer1' (Singer 1 / Lead), 'singer2' (Singer 2 / Partner), or 'both' (Both / Unison)
             * @default singer1
             * @enum {string}
             */
            singer?: "singer1" | "singer2" | "both";
            /**
             * Start Time
             * @description Line start time in seconds (non-negative)
             */
            start_time: number;
            /**
             * Text
             * @description Line text
             * @default
             */
            text?: string;
            /**
             * Words
             * @description Word-level timing tokens
             */
            words?: components["schemas"]["WordTimingSchema"][];
        };
        /** LyricsReviewedRequest */
        LyricsReviewedRequest: {
            /**
             * Reviewed
             * @description True marks the song's lyrics as right as they are now, so the lyric check's warning stays off until the words change; false takes the mark off
             * @default true
             */
            reviewed?: boolean;
        };
        /** LyricsUpdateRequest */
        LyricsUpdateRequest: {
            /**
             * Lines
             * @description List of lyric line timing models
             */
            lines: components["schemas"]["LyricLineSchema"][];
            /**
             * Rev
             * @description The lyrics revision this save was made from. A stale revision is refused
             */
            rev?: number | null;
        };
        /** MelodyResponse */
        MelodyResponse: {
            /**
             * Detected
             * @description False when no sung pitch was found
             */
            detected: boolean;
            /**
             * High
             * @description The high end of the sung range, as a MIDI note number
             */
            high: number | null;
            /**
             * Hop
             * @description Seconds between frames
             */
            hop: number;
            /**
             * Low
             * @description The low end of the sung range, as a MIDI note number
             */
            low: number | null;
            /**
             * Midi
             * @description One MIDI note number per frame, in the song's original key; null where nothing is sung
             */
            midi: (number | null)[];
            /** Project Id */
            project_id: string;
            /**
             * Source
             * @description What the melody was read from: the lead part of split vocals, or the whole vocal stem
             * @enum {string}
             */
            source: "lead" | "vocals";
            /**
             * Start
             * @description Seconds from the start of the song to the first frame
             */
            start: number;
            /**
             * Version
             * @description The version of the melody analysis that made this
             */
            version: number;
        };
        /** MixRequest */
        MixRequest: {
            /**
             * Guide Volume
             * @description Guide vocal blend level (0.0 to 1.0)
             * @default 0
             */
            guide_volume?: number;
            /**
             * Semitones
             * @description Pitch shift in semitones (-12 to +12)
             * @default 0
             */
            semitones?: number;
            /**
             * Seq
             * @description The mix request's place in this song's sequence. A request that finishes after a later one does not store its key
             */
            seq?: number | null;
            /** @description Which vocal parts stay in the mix, and each singer's level */
            vocal_levels?: components["schemas"]["VocalLevels"] | null;
        };
        /** PracticeVocalRequest */
        PracticeVocalRequest: {
            /**
             * Semitones
             * @description The key the master plays in, in semitones from the original (-12 to +12)
             * @default 0
             */
            semitones?: number;
        };
        /** PracticeVocalResponse */
        PracticeVocalResponse: {
            /**
             * Semitones
             * @description The key of that file, in semitones from the original
             */
            semitones: number;
            /**
             * Status
             * @description "ok"
             */
            status: string;
            /**
             * Url
             * @description Where the song's vocals alone, at that key, are served
             */
            url: string;
        };
        /** ProcessRequest */
        ProcessRequest: {
            /**
             * Artist
             * @description The song's artist, as title
             */
            artist?: string | null;
            /**
             * Created By
             * @description Optional creator username or nickname
             */
            created_by?: string | null;
            /**
             * Custom Lyrics
             * @description Optional custom plain or LRC lyrics text
             */
            custom_lyrics?: string | null;
            /**
             * Retry
             * @description Start a failed or cancelled song again as it was first asked for: the lyrics pasted for it then are used, unless custom_lyrics brings others
             * @default false
             */
            retry?: boolean;
            /**
             * Separation Quality
             * @description Stem separation preset: 'fast', 'balanced' or 'best' (server default if unset)
             */
            separation_quality?: string | null;
            /**
             * Title
             * @description The song's title where the asker knows it (a song picked from the search), so the song has a name before its download says one
             */
            title?: string | null;
            /**
             * Url Or Id
             * @description A song link (YouTube, SoundCloud, Bandcamp, Vimeo, Internet Archive, or Spotify, Apple Music, TIDAL or Deezer, matched to YouTube) or an 11-character YouTube video ID
             */
            url_or_id: string;
        };
        /**
         * ProjectChordsResponse
         * @description Result payload for project chord queries.
         */
        ProjectChordsResponse: {
            /**
             * Chords
             * @description Timecoded harmonic chord segments
             */
            chords: components["schemas"]["ChordSegmentSchema"][];
            /**
             * Chords Rev
             * @description The revision of the saved chords
             * @default 0
             */
            chords_rev: number;
            /**
             * Detected
             * @description Whether chords were successfully detected or populated
             * @default true
             */
            detected: boolean;
            /**
             * Estimated Key
             * @description Estimated musical key of the track
             */
            estimated_key: string | null;
            /**
             * Project Id
             * @description Unique project identifier
             */
            project_id: string;
        };
        /** ProjectMetadataUpdate */
        ProjectMetadataUpdate: {
            /**
             * Artist
             * @description Optional updated artist name (max 300 chars)
             */
            artist?: string | null;
            /**
             * Key
             * @description The key the song is in, set by hand (e.g. 'Bb Major', 'F# Minor'); it wins over the key read from the chords. An empty value takes the choice back
             */
            key?: string | null;
            /**
             * Part Names
             * @description Names for the singer parts shown on the stage (e.g. {'singer2': 'Miho'}); an empty name goes back to the default label
             */
            part_names?: {
                [key: string]: string;
            } | null;
            /**
             * Title
             * @description Optional updated track title (max 300 chars)
             */
            title?: string | null;
            /**
             * User
             * @description The nickname the change comes from. A new title or artist is taken only from the nickname that made the song, or from the server's owner
             */
            user?: string | null;
        };
        /** RealignLineRequest */
        RealignLineRequest: {
            /**
             * Engine
             * @description Aligner to try (server setting if unset; 'dsp' for the fast one only)
             */
            engine?: ("auto" | "ctc" | "dsp") | null;
            /** @description The line as it is now in the studio */
            line: components["schemas"]["LyricLineSchema"];
            /**
             * Next Start
             * @description Start of the line after it: the line will not move later than this
             */
            next_start?: number | null;
            /**
             * Prev End
             * @description End of the line before it: the line will not move earlier than this
             */
            prev_end?: number | null;
            /**
             * Search Window
             * @description How far (seconds) to look either side of the line's current timing
             * @default 1.5
             */
            search_window?: number;
        };
        /** RealignLyricsRequest */
        RealignLyricsRequest: {
            /**
             * Background
             * @description Queue the alignment as a background job (202) that may use the neural aligner
             * @default false
             */
            background?: boolean;
            /**
             * Custom Lyrics
             * @description Optional custom plain or LRC lyrics text
             */
            custom_lyrics?: string | null;
            /**
             * Fetch Lrclib
             * @description Re-query LRCLIB using project title and artist
             * @default false
             */
            fetch_lrclib?: boolean;
            /**
             * Keep Manual
             * @description Keep the word timing of lines timed by hand (align_method 'manual')
             * @default false
             */
            keep_manual?: boolean;
            /**
             * Lines
             * @description Re-time these lines (the studio's current lyrics) instead of new lyrics
             */
            lines?: components["schemas"]["LyricLineSchema"][] | null;
            /**
             * Lyric Source Id
             * @description The LRCLIB listing that custom_lyrics were taken from, if any
             */
            lyric_source_id?: number | string | null;
        };
        /** RenderRequest */
        RenderRequest: {
            /**
             * Aspect Ratio
             * @description Canvas aspect ratio: strictly '16:9' or '9:16'
             * @default 16:9
             * @enum {string}
             */
            aspect_ratio?: "16:9" | "9:16";
            /**
             * Custom Bg Id
             * @description Optional custom background image ID
             */
            custom_bg_id?: string | null;
            /**
             * Guide Volume
             * @description Guide vocal blend level (0.0 to 1.0)
             * @default 0
             */
            guide_volume?: number;
            /**
             * Include Chords
             * @description Include transposed chord progression cues in subtitles/video overlay
             * @default false
             */
            include_chords?: boolean;
            /**
             * Include Countdown
             * @description Include instrumental gap countdown cues in subtitles
             * @default true
             */
            include_countdown?: boolean;
            /**
             * Include Visualizer
             * @description Composite beat-reactive audio visualizer into MP4
             * @default false
             */
            include_visualizer?: boolean;
            /**
             * Semitones
             * @description Pitch shift in semitones (-12 to +12)
             * @default 0
             */
            semitones?: number;
            /**
             * Style Config
             * @description Visual theme styling options
             */
            style_config?: {
                [key: string]: unknown;
            } | null;
            /**
             * Sync Mode
             * @description Lyric synchronization display mode: 'word' (progressive \kf sweep) or 'line' (instant solid line highlight)
             * @default word
             * @enum {string}
             */
            sync_mode?: "word" | "line";
            /** @description Which vocal parts stay in the mix, and each singer's level */
            vocal_levels?: components["schemas"]["VocalLevels"] | null;
        };
        /** ReseparateRequest */
        ReseparateRequest: {
            /**
             * Keep Manual
             * @description When re-timing, keep the word timing of lines timed by hand
             * @default false
             */
            keep_manual?: boolean;
            /**
             * Quality
             * @description Stem separation preset: 'fast', 'balanced' or 'best'
             */
            quality: string;
            /**
             * Realign Lyrics
             * @description Re-time the words against the new vocal stem afterwards
             * @default false
             */
            realign_lyrics?: boolean;
            /**
             * Redetect Chords
             * @description Replace the chords with a fresh detection afterwards
             * @default false
             */
            redetect_chords?: boolean;
        };
        /** SearchRequest */
        SearchRequest: {
            /**
             * Limit
             * @description Max results to return
             * @default 5
             */
            limit?: number | null;
            /**
             * Query
             * @description Search query
             */
            query: string;
        };
        /** SheetCapo */
        SheetCapo: {
            /** Capo */
            capo: number;
            /** Chords */
            chords: string[];
            /** Key */
            key: string | null;
        };
        /**
         * SheetChord
         * @description A chord on the sheet, and the stored chords it stands for.
         */
        SheetChord: {
            /**
             * Carried
             * @description It began before the line it opens (still sounding)
             * @default false
             */
            carried: boolean;
            /**
             * Indexes
             * @description Indexes into the song's stored chords of the chords this one stands for
             */
            indexes: number[];
            /**
             * Name
             * @description The chord as the sheet writes it
             */
            name: string;
        };
        /** SheetKey */
        SheetKey: {
            /**
             * Name
             * @description The key the sheet is written in
             */
            name: string;
            /**
             * Own
             * @description The song's own key
             */
            own: string;
            /**
             * Shapes
             * @description With a capo: the key of the shapes the hands play
             */
            shapes: string | null;
            /**
             * Source
             * @enum {string}
             */
            source: "chosen" | "chords" | "vocals";
            /** Sure */
            sure: boolean;
        };
        /** SheetLine */
        SheetLine: {
            /**
             * Added
             * @description 'repeat' or 'heard' for a line the studio added
             */
            added: string | null;
            /**
             * Part
             * @description Who sings from this line on, where the singer changes
             */
            part: string | null;
            /** Romaji */
            romaji: string | null;
            /** Start */
            start: number;
            /** Text */
            text: string;
            /** Words */
            words: components["schemas"]["SheetWord"][];
        };
        /**
         * SheetResponse
         * @description A song's chord and lyric sheet (`services/sheet.build`).
         */
        SheetResponse: {
            /**
             * About
             * @description The key, the move and the capo in words
             */
            about: string | null;
            /**
             * Artist
             * @default
             */
            artist: string;
            /**
             * Capo
             * @default 0
             */
            capo: number;
            capo_suggestion: components["schemas"]["SheetCapo"] | null;
            /**
             * Has Chords
             * @default false
             */
            has_chords: boolean;
            /** Id */
            id: string | null;
            key: components["schemas"]["SheetKey"] | null;
            /**
             * Mode
             * @enum {string}
             */
            mode: "plain" | "full" | "none";
            /** Sections */
            sections: components["schemas"]["SheetSection"][];
            /**
             * Semitones
             * @description How far the sheet is moved from the song's own key
             */
            semitones: number;
            /**
             * Song Semitones
             * @description The key set in Audio mix
             * @default 0
             */
            song_semitones: number;
            /** Title */
            title: string;
        };
        /**
         * SheetSection
         * @description A stanza ("lines"), the music around the singing ("intro", "break", "outro") or, for
         *     a song without lyrics, a row of its chords ("chords").
         */
        SheetSection: {
            /** Chords */
            chords: components["schemas"]["SheetChord"][];
            /**
             * Kind
             * @enum {string}
             */
            kind: "lines" | "intro" | "break" | "outro" | "chords";
            /** Lines */
            lines: components["schemas"]["SheetLine"][];
            /**
             * Seconds
             * @description How long an intro, break or outro is
             */
            seconds: number | null;
            /** Start */
            start: number | null;
        };
        /**
         * SheetWord
         * @description A word of a line, with the chords that start on it.
         */
        SheetWord: {
            /** Chords */
            chords: components["schemas"]["SheetChord"][];
            /**
             * Space
             * @description Whether a space follows the word in the line
             */
            space: boolean;
            /**
             * Start
             * @description When the word is sung, in seconds
             */
            start: number;
            /** Text */
            text: string;
        };
        /** ShowBlockCreate */
        ShowBlockCreate: {
            /**
             * Kind
             * @description What the words name
             * @enum {string}
             */
            kind: "artist" | "song";
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            /**
             * Words
             * @description The artist or the song the venue does not take
             */
            words: string;
        };
        /**
         * ShowCheers
         * @description What a guest's phone tapped while somebody sang (`services/show_cheers`).
         */
        ShowCheers: {
            /**
             * Cheers
             * @description How many of each kind were tapped since the last send
             */
            cheers: {
                [key: string]: number;
            };
            /**
             * Device
             * @description The phone cheering
             */
            device: string;
        };
        /** ShowCheersCollect */
        ShowCheersCollect: {
            /**
             * Host
             * @description The screen collecting
             */
            host: string;
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
        };
        /** ShowGuestRequest */
        ShowGuestRequest: {
            /**
             * Device
             * @description The phone asking
             */
            device: string;
            /**
             * Singer
             * @description Who asked for it
             * @default
             */
            singer?: string;
            /**
             * Song
             * @description The song asked for, as the guest typed it
             */
            song: string;
        };
        /** ShowGuestSearch */
        ShowGuestSearch: {
            /** Device */
            device: string;
            /**
             * More
             * @description List more videos than a first search does
             * @default false
             */
            more?: boolean;
            /** Query */
            query: string;
        };
        /** ShowHostBeat */
        ShowHostBeat: {
            /** Host */
            host: string;
            /**
             * Playing
             * @description A song is on stage now
             * @default false
             */
            playing?: boolean;
            /**
             * Ran
             * @description The remote's commands this screen has carried out
             */
            ran?: string[];
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            /** @description What the player is doing, for a remote to show */
            status?: components["schemas"]["ShowHostStatus"] | null;
            /**
             * Take
             * @description Take the show from the screen that has it
             * @default false
             */
            take?: boolean;
        };
        /**
         * ShowHostHouse
         * @description The house music as the host screen has it.
         */
        ShowHostHouse: {
            /**
             * On
             * @default false
             */
            on?: boolean;
            /**
             * Playing
             * @description What the room hears of it now, or nothing
             * @default
             */
            playing?: string;
            /**
             * Volume
             * @default 0
             */
            volume?: number;
        };
        /**
         * ShowHostResume
         * @description The singer whose song was cut off, and where it would be picked up.
         */
        ShowHostResume: {
            /** At */
            at: number;
            /** Entry */
            entry: string;
        };
        /** ShowHostShout */
        ShowHostShout: {
            /**
             * Confetti
             * @default false
             */
            confetti?: boolean;
            /** Text */
            text: string;
        };
        /**
         * ShowHostStatus
         * @description What the host screen's player is doing, for a remote to show: who is on, whether
         *     their song plays, where it is, and what stands in its way. Kept in memory only.
         */
        ShowHostStatus: {
            /**
             * Counting
             * @description The stage window is counting the singer in
             * @default false
             */
            counting?: boolean;
            /**
             * Duration
             * @default 0
             */
            duration?: number;
            /**
             * Entry
             * @description The entry on stage
             */
            entry?: string | null;
            /** @description The house music; nothing where the screen has none */
            house?: components["schemas"]["ShowHostHouse"] | null;
            /**
             * Loading
             * @description The song is being loaded or is starting
             * @default false
             */
            loading?: boolean;
            /**
             * Playing
             * @default false
             */
            playing?: boolean;
            resume?: components["schemas"]["ShowHostResume"] | null;
            shout?: components["schemas"]["ShowHostShout"] | null;
            /**
             * Stage
             * @description A stage window is open
             * @default false
             */
            stage?: boolean;
            /**
             * Time
             * @default 0
             */
            time?: number;
            trouble?: components["schemas"]["ShowHostTrouble"] | null;
            /**
             * Volume
             * @default 1
             */
            volume?: number;
            /** @description The walk-up song of the singer who is up */
            walkup?: components["schemas"]["ShowHostWalkUp"] | null;
        };
        /**
         * ShowHostTrouble
         * @description Why the song on stage is not playing, as the host screen says it.
         */
        ShowHostTrouble: {
            /**
             * Kind
             * @enum {string}
             */
            kind: "no-stage" | "blocked" | "fetching" | "failed";
            /**
             * Message
             * @default
             */
            message?: string;
            /**
             * Progress
             * @default 0
             */
            progress?: number;
        };
        /**
         * ShowHostWalkUp
         * @description The walk-up song of the singer who is called next.
         */
        ShowHostWalkUp: {
            /** Entry */
            entry: string;
            /**
             * Playing
             * @description It has the room now
             * @default false
             */
            playing?: boolean;
            /**
             * Ready
             * @description Its copy is there to play
             * @default false
             */
            ready?: boolean;
            /** Song */
            song: string;
        };
        /** ShowLoginRequest */
        ShowLoginRequest: {
            /**
             * Password
             * @description The server's show passphrase
             */
            password: string;
        };
        /**
         * ShowLove
         * @description A guest's love for the song on stage, or their love taken back (`services/show_loves`).
         */
        ShowLove: {
            /**
             * Device
             * @description The phone loving it
             */
            device: string;
            /**
             * Loved
             * @description False takes this phone's love back
             * @default true
             */
            loved?: boolean;
        };
        /**
         * ShowMusicAdd
         * @description A song for a room's house music, as a music catalog names it.
         */
        ShowMusicAdd: {
            /**
             * Artist
             * @description Who recorded it
             * @default
             */
            artist?: string;
            /**
             * Duration
             * @description The recording's length in seconds, when it is known
             */
            duration?: number | null;
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            /**
             * Title
             * @description The song's title
             */
            title: string;
        };
        /**
         * ShowMusicAddAll
         * @description A playlist's songs for a room's house music.
         */
        ShowMusicAddAll: {
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            /** Songs */
            songs: components["schemas"]["ShowMusicSong"][];
        };
        /** ShowMusicClosing */
        ShowMusicClosing: {
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            /**
             * Track
             * @description The song played when the credits roll; null for none
             */
            track?: string | null;
        };
        /** ShowMusicSearch */
        ShowMusicSearch: {
            /**
             * Query
             * @description The song to find for the house music, or the link of a Spotify playlist
             */
            query: string;
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
        };
        /** ShowMusicSong */
        ShowMusicSong: {
            /**
             * Artist
             * @description Who recorded it
             * @default
             */
            artist?: string;
            /**
             * Duration
             * @description The recording's length in seconds, when it is known
             */
            duration?: number | null;
            /**
             * Title
             * @description The song's title
             */
            title: string;
        };
        /** ShowNightSave */
        ShowNightSave: {
            /**
             * Host
             * @description The host screen saving
             */
            host: string;
            /**
             * New Code
             * @description Replace the sign-up code
             * @default false
             */
            new_code?: boolean;
            /**
             * New Night
             * @description Start another night with this save
             * @default false
             */
            new_night?: boolean;
            /**
             * Put Back
             * @description Queue entries the host put back with Undo, so they are not counted as sung
             */
            put_back?: string[] | null;
            /** Queue */
            queue?: components["schemas"]["ShowQueueEntry"][];
            /**
             * Rev
             * @description The revision this save was made from
             */
            rev: number;
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            signup?: components["schemas"]["ShowSignupSettings"] | null;
            /**
             * Theme
             * @description The night's theme, "" for none; left out, it stays as it is
             */
            theme?: string | null;
            /**
             * Title
             * @default
             */
            title?: string;
            /**
             * Turns
             * @default true
             */
            turns?: boolean;
            /**
             * Wheel
             * @description What the roulette's wheel holds: `videos`, `library` or `both` (anything else is `videos`); left out, it stays as it is
             */
            wheel?: string | null;
        };
        /** ShowQueueEntry */
        ShowQueueEntry: {
            /**
             * First
             * @description Whether it is the singer's first time singing here, as the guest or the host said; left out when nobody said
             */
            first?: boolean | null;
            /**
             * Hold
             * @description A waiting singer who is not there: they keep their place, uncalled
             */
            hold?: boolean | null;
            /** Id */
            id: string;
            /**
             * Partners
             * @description Who else sings it, for a duet or a group: names (`show_singers`)
             */
            partners?: unknown;
            roulette?: components["schemas"]["ShowRoulette"] | null;
            /** Singer */
            singer: string;
            source: components["schemas"]["ShowSongSource"];
            /**
             * Status
             * @enum {string}
             */
            status: "waiting" | "playing" | "done" | "skipped";
        };
        /**
         * ShowRemoteCommand
         * @description One thing a remote asks the host screen to do (`services/show_remote`). `id` is the
         *     remote's own name for it: sent twice, a command is carried out once.
         */
        ShowRemoteCommand: {
            /**
             * After
             * @description `move`: behind the anchor, not ahead of it
             * @default false
             */
            after?: boolean;
            /**
             * Anchor
             * @description `move`: the entry to stand beside
             */
            anchor?: string | null;
            /**
             * Confetti
             * @default false
             */
            confetti?: boolean;
            /**
             * Entry
             * @description The queue entry or the sign-up
             */
            entry?: string | null;
            /**
             * Head
             * @description `recall`: as the next to sing
             * @default false
             */
            head?: boolean;
            /** Id */
            id: string;
            /**
             * Name
             * @enum {string}
             */
            name: "play" | "pause" | "restart" | "retry" | "clear-finished" | "shout-down" | "end" | "skip" | "start" | "spin" | "take-off" | "recall" | "again" | "signup-add" | "signup-turn-away" | "add" | "move" | "hold" | "rename" | "volume" | "signup" | "turns" | "wheel" | "shout" | "call-up" | "call-up-stop" | "house" | "house-volume" | "last-call" | "swap";
            /**
             * Off
             * @description `last-call`: no last call any more
             * @default false
             */
            off?: boolean;
            /**
             * On
             * @description `signup`, `turns` and `house`: the switch. `hold`: on hold, or back
             */
            on?: boolean | null;
            /**
             * Partners
             * @description `add`: who else sings it
             */
            partners?: unknown;
            /**
             * Resume
             * @description `start`: from where the song was cut off
             * @default false
             */
            resume?: boolean;
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            roulette?: components["schemas"]["ShowRoulette"] | null;
            /**
             * Seconds
             * @description `last-call`: phones take no new songs once this long has passed
             */
            seconds?: number | null;
            /** Singer */
            singer?: string | null;
            source?: components["schemas"]["ShowSongSource"] | null;
            /** Text */
            text?: string | null;
            /**
             * Volume
             * @description `volume`: the song's. `house-volume`: the music's
             */
            volume?: number | null;
            /**
             * Wheel
             * @description `wheel`: what the roulette's wheel holds from now on
             */
            wheel?: ("videos" | "library" | "both") | null;
        };
        /**
         * ShowRoulette
         * @description That an entry's song was drawn by the roulette (`services/show_roulette`): whether the
         *     wheel has been spun for the room (`shown`; until then nobody is told the song), the song
         *     as the wheel names it, and the songs it passes before it stops.
         */
        ShowRoulette: {
            /**
             * Key
             * @default
             */
            key?: string;
            /** Reel */
            reel?: components["schemas"]["ShowRouletteSong"][];
            /**
             * Shown
             * @default false
             */
            shown?: boolean;
            song: components["schemas"]["ShowRouletteSong"];
        };
        /** ShowRouletteDraw */
        ShowRouletteDraw: {
            /**
             * Exclude
             * @description The keys of what tonight's queue already holds, which are not drawn
             */
            exclude?: string[];
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            /**
             * Wheel
             * @description What the wheel holds: the `videos` alone (the songs everybody knows, each sung to a karaoke video; what a night starts with, and what is drawn from when this is left out), the `library`'s finished songs alone, or `both`
             * @default videos
             * @enum {string}
             */
            wheel?: "videos" | "library" | "both";
        };
        /**
         * ShowRouletteSong
         * @description A song as a roulette's wheel names it.
         */
        ShowRouletteSong: {
            /**
             * Artist
             * @default
             */
            artist?: string;
            /** Title */
            title: string;
        };
        /** ShowSignUp */
        ShowSignUp: {
            /**
             * Device
             * @description The phone signing up
             */
            device: string;
            /**
             * First
             * @description `true`: it is their first time singing here (a first-timers night)
             */
            first?: unknown;
            /**
             * Partners
             * @description Who sings it with them, for a duet or a group: names
             */
            partners?: unknown;
            /**
             * Request
             * @description The phone's own name for this sign-up: sent again, it signs up once
             */
            request?: string | null;
            /**
             * Same
             * @description `true`: the singer tonight already has under this name is this guest
             */
            same?: unknown;
            /** Singer */
            singer: string;
            source: components["schemas"]["ShowSongSource"];
        };
        /** ShowSignUpLater */
        ShowSignUpLater: {
            /**
             * Device
             * @description The phone asking
             */
            device: string;
        };
        /** ShowSignupSettings */
        ShowSignupSettings: {
            /**
             * Auto
             * @description Sign-ups join the queue by themselves, without the host adding each
             */
            auto?: boolean | null;
            /**
             * First Timers
             * @description A first-timers night: a phone asks whether it is its singer's first time singing here, and the stage window welcomes a first-timer
             */
            first_timers?: boolean | null;
            /**
             * Last Call
             * @description Last call: the seconds until sign-up takes no new songs (0 for now), or a negative number for no last call
             */
            last_call?: unknown;
            /**
             * Limit
             * @description How many songs one phone may have waiting at once
             */
            limit?: unknown;
            /**
             * On Stage
             * @description The stage window shows the sign-up code between singers
             */
            on_stage?: boolean | null;
            /**
             * Open
             * @description Guests can sign up from their phones
             */
            open?: boolean | null;
        };
        /** ShowSignupsTaken */
        ShowSignupsTaken: {
            /**
             * Away
             * @description The ones of `ids` the host turned away: their phones are told so
             */
            away?: string[];
            /**
             * Heard
             * @description Sign-ups the host has learned were taken back by their singer
             */
            heard?: string[];
            /** Host */
            host: string;
            /** Ids */
            ids?: string[];
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
        };
        /**
         * ShowSongChange
         * @description Another song for a sign-up of the phone's own, sung in the place it holds.
         */
        ShowSongChange: {
            /**
             * Device
             * @description The phone asking
             */
            device: string;
            source: components["schemas"]["ShowSongSource"];
        };
        /**
         * ShowSongSource
         * @description What a queue entry sings: a song from the library or a karaoke video on YouTube. The
         *     names are the host screen's own (`projectId`, `videoId`): the queue is its data.
         */
        ShowSongSource: {
            /**
             * Artist
             * @default
             */
            artist?: string;
            /** By */
            by?: string | null;
            /** Duration */
            duration?: number | null;
            /**
             * Kind
             * @enum {string}
             */
            kind: "library" | "youtube";
            /** Projectid */
            projectId?: string | null;
            /** Song */
            song?: string | null;
            /** Thumbnail */
            thumbnail?: string | null;
            /** Title */
            title: string;
            /** Videoid */
            videoId?: string | null;
        };
        /** ShowVideoMark */
        ShowVideoMark: {
            /**
             * Channel
             * @default
             */
            channel?: string;
            /**
             * Mark
             * @description The host's verdict on the video here; null takes it off
             */
            mark: ("like" | "dislike") | null;
            /**
             * Title
             * @default
             */
            title?: string;
        };
        /** ShowVideoSearch */
        ShowVideoSearch: {
            /**
             * More
             * @description List more videos than a first search does
             * @default false
             */
            more?: boolean;
            /**
             * Query
             * @description The song to find karaoke videos of
             */
            query: string;
        };
        /**
         * ShowWalkUpSet
         * @description The song a singer walks up to, as a music catalog names it.
         */
        ShowWalkUpSet: {
            /**
             * Artist
             * @description Who recorded it
             * @default
             */
            artist?: string;
            /**
             * Duration
             * @description The recording's length in seconds, when it is known
             */
            duration?: number | null;
            /**
             * Room
             * @description The show's room
             * @default main
             */
            room?: string;
            /** Singer */
            singer: string;
            /**
             * Title
             * @description The song's title
             */
            title: string;
        };
        /** SongLoopRequest */
        SongLoopRequest: {
            /**
             * Model
             * @description The video model, one of those GET /api/capabilities offers under song_loop.models; leave out for the server's default
             */
            model?: string | null;
            /**
             * Prompt
             * @description What the loop shows, in words; leave out to have it written from the lyrics
             */
            prompt?: string | null;
        };
        /** SongRequestCreate */
        SongRequestCreate: {
            /**
             * Show
             * @description The name of the night
             */
            show?: string | null;
            /**
             * Singer
             * @description Who asked for it
             */
            singer?: string | null;
            /**
             * Song
             * @description The song asked for, as the host typed it (title, with the artist if known)
             */
            song: string;
        };
        /** SongSearchRequest */
        SongSearchRequest: {
            /**
             * Limit
             * @description Max songs to return
             * @default 8
             */
            limit?: number | null;
            /**
             * Query
             * @description A song title, an artist, or both; misspellings are tolerated
             */
            query: string;
        };
        /**
         * UploadRetryRequest
         * @description Starts a failed or cancelled song from an uploaded file again.
         */
        UploadRetryRequest: {
            /**
             * Separation Quality
             * @description Stem separation preset for this try; the song's own when unset
             */
            separation_quality?: string | null;
        };
        /** ValidationError */
        ValidationError: {
            /** Context */
            ctx?: Record<string, never>;
            /** Input */
            input?: unknown;
            /** Location */
            loc: (string | number)[];
            /** Message */
            msg: string;
            /** Error Type */
            type: string;
        };
        /**
         * VocalLevels
         * @description Which of a song's vocals stay in the mix (see backend.services.vocal_mix). A level
         *     that is not set takes the guide vocal's.
         */
        VocalLevels: {
            /**
             * Backing
             * @description Level of the backing vocals, once the vocals are split into lead and backing
             */
            backing?: number | null;
            /**
             * Both
             * @description Level of the lead during lines sung together
             */
            both?: number | null;
            /**
             * By
             * @description 'lines': the lead takes each singer's level during that singer's lines; 'voices': the lead is its male and female voice, each at its level
             */
            by?: ("lines" | "voices") | null;
            /**
             * Female
             * @description Level of the female voice, once the voices are split
             */
            female?: number | null;
            /**
             * Male
             * @description Level of the male voice, once the voices are split
             */
            male?: number | null;
            /**
             * Singer1
             * @description Level of the lead during Singer 1's lines
             */
            singer1?: number | null;
            /**
             * Singer2
             * @description Level of the lead during Singer 2's lines
             */
            singer2?: number | null;
        };
        /**
         * VocalRangeData
         * @description Acoustic vocal range and key estimation metadata for an isolated vocal track.
         */
        VocalRangeData: {
            /**
             * Estimated Key
             * @description Estimated musical key (e.g. 'G Major', 'C# Minor', or 'Unknown')
             * @default Unknown
             */
            estimated_key: string;
            /**
             * Highest Hz
             * @description Fundamental frequency of highest sung note in Hertz
             */
            highest_hz: number | null;
            /**
             * Highest Note
             * @description Highest sung note in Scientific Pitch Notation (e.g. 'E4')
             */
            highest_note: string | null;
            /**
             * Is Voiced
             * @description Whether voiced singing frames were detected in the vocal track
             * @default false
             */
            is_voiced: boolean;
            /**
             * Key Confidence
             * @description Confidence score of key estimation between 0.0 and 1.0
             * @default 0
             */
            key_confidence: number;
            /**
             * Lowest Hz
             * @description Fundamental frequency of lowest sung note in Hertz
             */
            lowest_hz: number | null;
            /**
             * Lowest Note
             * @description Lowest sung note in Scientific Pitch Notation (e.g. 'C#3')
             */
            lowest_note: string | null;
            /**
             * Median Hz
             * @description Median fundamental frequency in Hertz
             */
            median_hz: number | null;
            /**
             * Median Note
             * @description Median sung note (50th percentile)
             */
            median_note: string | null;
            /**
             * Tessitura High Hz
             * @description Comfortable tessitura upper bound frequency in Hertz
             */
            tessitura_high_hz: number | null;
            /**
             * Tessitura High Note
             * @description Comfortable tessitura upper bound note (85th percentile)
             */
            tessitura_high_note: string | null;
            /**
             * Tessitura Low Hz
             * @description Comfortable tessitura lower bound frequency in Hertz
             */
            tessitura_low_hz: number | null;
            /**
             * Tessitura Low Note
             * @description Comfortable tessitura lower bound note (15th percentile)
             */
            tessitura_low_note: string | null;
            /**
             * Total Frames Count
             * @description Total count of audio frames evaluated
             * @default 0
             */
            total_frames_count: number;
            /**
             * Voiced Frames Count
             * @description Total count of voiced audio frames detected
             * @default 0
             */
            voiced_frames_count: number;
        };
        /** VocalSplitRequest */
        VocalSplitRequest: {
            /**
             * Kind
             * @description Which split of the vocal stem to make: 'lead_backing' or 'male_female'
             * @default lead_backing
             * @enum {string}
             */
            kind?: "lead_backing" | "male_female";
        };
        /**
         * WhatsNewItem
         * @description One feature or fix on the What's new page, already worded for a singer.
         */
        WhatsNewItem: {
            /**
             * Text
             * @description The change, without commit hashes or changelog markup
             */
            text: string;
        };
        /**
         * WhatsNewNotes
         * @description GET /api/whats-new: every release CHANGELOG.md holds that has a feature or a fix.
         */
        WhatsNewNotes: {
            /**
             * Releases
             * @description Newest first
             */
            releases: components["schemas"]["WhatsNewRelease"][];
        };
        /**
         * WhatsNewRelease
         * @description One released version on the What's new page.
         */
        WhatsNewRelease: {
            /**
             * Date
             * @description The day it was released, as 2026-12-31
             */
            date: string;
            /**
             * Features
             * @description What the release added
             */
            features: components["schemas"]["WhatsNewItem"][];
            /**
             * Fixes
             * @description What the release fixed
             */
            fixes: components["schemas"]["WhatsNewItem"][];
            /**
             * Version
             * @description The release, as 2.38.0
             */
            version: string;
        };
        /** WordTimingSchema */
        WordTimingSchema: {
            /**
             * End Time
             * @description Word end time in seconds (non-negative)
             */
            end_time: number;
            /**
             * Start Time
             * @description Word start time in seconds (non-negative)
             */
            start_time: number;
            /**
             * Word
             * @description Word text
             */
            word: string;
        };
        /**
         * YouTubeStatus
         * @description Whether YouTube is answering this server now (GET /api/youtube/status). A kind is
         *     failing after several failures in a row for different songs, with none working since.
         */
        YouTubeStatus: {
            /**
             * Downloads Failing
             * @description Song downloads from YouTube are failing: a pasted YouTube link will not work
             */
            downloads_failing: boolean;
            /**
             * Search Failing
             * @description YouTube searches are failing
             */
            search_failing: boolean;
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    send_test_alert_api_admin_alerts_test_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    list_api_tokens_api_admin_api_tokens_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    create_api_token_api_admin_api_tokens_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ApiTokenCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    revoke_api_token_api_admin_api_tokens__token_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                token_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_bin_api_admin_bin_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    empty_bin_api_admin_bin_delete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    delete_from_bin_api_admin_bin__entry__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                entry: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    restore_from_bin_api_admin_bin__entry__restore_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                entry: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    clear_client_errors_api_admin_client_errors_delete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    dismiss_feedback_api_admin_feedback__item_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                item_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    admin_login_api_admin_login_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AdminLoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_settings_api_admin_settings_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    save_settings_api_admin_settings_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AdminSettingsUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_stats_api_admin_stats_get: {
        parameters: {
            query?: {
                /** @description How many minutes the asker's clock is ahead of UTC */
                tz?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    admin_status_api_admin_status_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    auth_login_api_auth_login_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    auth_logout_api_auth_logout_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    auth_show_login_api_auth_show_login_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowLoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    auth_show_renew_api_auth_show_renew_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    auth_status_api_auth_status_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    delete_background_api_background__bg_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                bg_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    capabilities_api_capabilities_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    report_client_error_api_client_errors_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ClientErrorRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    open_demo_song_api_demo_song_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    send_feedback_api_feedback_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FeedbackRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    health_check_api_health_get: {
        parameters: {
            query?: {
                check_remote?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    system_update_action_health: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    list_karaoke_requests_api_karaoke_requests_get: {
        parameters: {
            query?: {
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    create_karaoke_request_api_karaoke_requests_post: {
        parameters: {
            query?: never;
            header?: {
                "Idempotency-Key"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["KaraokeRequestCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_karaoke_request_api_karaoke_requests__request_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                request_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    choose_karaoke_request_api_karaoke_requests__request_id__choice_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                request_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["KaraokeRequestChoice"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    process_track_api_process_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProcessRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_project_api_project__project_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    delete_project_api_project__project_id__delete: {
        parameters: {
            query?: {
                /** @description The nickname the request comes from. A song is deleted only by the nickname that made it, or by the server's owner (403 otherwise) */
                user?: string | null;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_project_metadata_api_project__project_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProjectMetadataUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_album_api_project__project_id__album_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    make_album_songs_api_project__project_id__album_songs_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AlbumSongsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    make_album_whole_api_project__project_id__album_whole_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AlbumWholeRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_project_backdrop_api_project__project_id__backdrop_get: {
        parameters: {
            query?: {
                /** @description Video format */
                aspect?: "16:9" | "9:16";
                /** @description The larger still the drifting style pans across */
                drift?: boolean;
                /** @description Stage look id: the art as that look treats it */
                look?: string | null;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_project_api_project__project_id__cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_render_api_project__project_id__cancel_render_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_project_chords_api_project__project_id__chords_get: {
        parameters: {
            query?: {
                semitones?: number;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectChordsResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_project_chords_endpoint_api_project__project_id__chords_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChordsUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    force_redetect_chords_api_project__project_id__chords_detect_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectChordsResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_project_cover_api_project__project_id__cover_get: {
        parameters: {
            query?: {
                /** @description Side of the square, in pixels */
                size?: "96" | "192";
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_project_ass_api_project__project_id__export_ass_get: {
        parameters: {
            query?: {
                /** @description Canvas aspect ratio: strictly '16:9' or '9:16' */
                aspect_ratio?: string;
                /** @description Stage look id */
                theme_id?: string | null;
                /** @description Optional primary (sung) ASS or CSS hex color override */
                primary_color?: string | null;
                /** @description Optional secondary (unsung) ASS or CSS hex color override */
                secondary_color?: string | null;
                /** @description Font size scale factor (0.5 to 3.0) */
                font_size_scale?: number;
                /** @description Include instrumental gap countdown cues in generated .ass script */
                include_countdown?: boolean;
                /** @description Include transposed chord progression cues in generated .ass script */
                include_chords?: boolean;
                /** @description Pitch shift in semitones for chord transposition (-12 to +12) */
                semitones?: number;
                /** @description Lyric synchronization mode: 'word' or 'line' */
                sync_mode?: string;
                /** @description Optional Singer 2 sung color (CSS hex or ASS) for duet lines */
                singer2_color?: string | null;
                /** @description Optional sung color (CSS hex or ASS) for lines sung by both singers */
                both_color?: string | null;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_project_audio_stem_api_project__project_id__export_audio__stem_type__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                stem_type: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_project_chord_sheet_api_project__project_id__export_chord_sheet_get: {
        parameters: {
            query?: {
                /** @description How far the sheet is moved from the song's own key, in semitones (default: the key set in Audio mix) */
                semitones?: number | null;
                /** @description The fret a guitar's capo is on */
                capo?: number;
                /** @description plain: the detector's sevenths taken off; full: as stored; none: lyrics only */
                chords?: string;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    export_project_lrc_api_project__project_id__export_lrc_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_project_favorite_api_project__project_id__favorite_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FavoriteRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_lyrics_api_project__project_id__lyrics_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LyricsUpdateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_lyrics_reviewed_api_project__project_id__lyrics_reviewed_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LyricsReviewedRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_lyric_candidates_api_project__project_id__lyrics_candidates_get: {
        parameters: {
            query?: {
                track_name?: string | null;
                artist_name?: string | null;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_heard_lyrics_api_project__project_id__lyrics_heard_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    song_melody_api_project__project_id__melody_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MelodyResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    update_project_metadata_api_project__project_id__metadata_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProjectMetadataUpdate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    mix_audio_api_project__project_id__mix_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MixRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    practice_vocal_api_project__project_id__practice_vocal_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PracticeVocalRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PracticeVocalResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    realign_one_line_api_project__project_id__realign_line_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RealignLineRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    realign_lyrics_api_project__project_id__realign_lyrics_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RealignLyricsRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_realignment_api_project__project_id__realign_lyrics_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    recommend_key_api_project__project_id__recommend_key_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["KeyRecommendationRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["KeyRecommendationResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    render_video_api_project__project_id__render_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RenderRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    reseparate_api_project__project_id__reseparate_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReseparateRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_reseparation_api_project__project_id__reseparate_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    retry_upload_api_project__project_id__retry_upload_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": components["schemas"]["UploadRetryRequest"] | null;
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_project_sheet_api_project__project_id__sheet_get: {
        parameters: {
            query?: {
                /** @description How far the sheet is moved from the song's own key, in semitones (default: the key set in Audio mix) */
                semitones?: number | null;
                /** @description The fret a guitar's capo is on */
                capo?: number;
                /** @description plain: the detector's sevenths taken off; full: as stored; none: lyrics only */
                chords?: string;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SheetResponse"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    make_song_loop_api_project__project_id__song_loop_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SongLoopRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_song_loop_api_project__project_id__song_loop_delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_song_loop_api_project__project_id__song_loop_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_project_status_api_project__project_id__status_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_vocal_range_api_project__project_id__vocal_range_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VocalRangeData"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    reanalyze_vocal_range_api_project__project_id__vocal_range_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["VocalRangeData"];
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    split_vocals_api_project__project_id__vocal_split_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VocalSplitRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    cancel_vocal_split_api_project__project_id__vocal_split_cancel_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_voice_parts_api_project__project_id__voice_parts_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_project_waveform_api_project__project_id__waveform_get: {
        parameters: {
            query?: {
                /** @description Number of peaks */
                bins?: number;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    get_youtube_package_api_project__project_id__youtube_package_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    list_projects_api_projects_get: {
        parameters: {
            query?: {
                scope?: string | null;
                user?: string | null;
                /** @description Return only what a library card shows (title, artist, artwork, status, creator) and mark each entry "summary": true. Fetch a song in full with GET /api/project/{id}. */
                summary?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    warm_up_render_api_render_warmup_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    search_tracks_api_search_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SearchRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    song_picks_route_api_search_picks_get: {
        parameters: {
            query?: {
                /** @description The nickname asking: their own songs and favourites are not offered */
                user?: string | null;
                /** @description Which page of the standards; they wrap round */
                page?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    search_songs_api_search_songs_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SongSearchRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_blocklist_api_show_blocklist_get: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    add_to_blocklist_api_show_blocklist_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowBlockCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_from_blocklist_api_show_blocklist__entry_id__delete: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path: {
                entry_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_cheers_api_show_cheers_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowCheers"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    collect_show_cheers_api_show_cheers_collect_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowCheersCollect"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_request_song_api_show_guest_requests_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowGuestRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_show_history_api_show_history_get: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_show_history_night_api_show_history_nights__night_id__get: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path: {
                night_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_show_history_night_api_show_history_nights__night_id__delete: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path: {
                night_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_singer_history_api_show_history_singer_get: {
        parameters: {
            query: {
                /** @description The singer's name */
                name: string;
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    show_host_api_show_host_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowHostBeat"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    show_line_api_show_line_get: {
        parameters: {
            query?: {
                /** @description The phone asking */
                device?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_loves_api_show_loves_get: {
        parameters: {
            query: {
                /** @description The phone asking */
                device: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_love_api_show_loves_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowLove"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_unlove_api_show_loves__love_id__delete: {
        parameters: {
            query: {
                /** @description The phone asking */
                device: string;
            };
            header?: never;
            path: {
                love_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_show_music_api_show_music_get: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    add_show_music_api_show_music_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowMusicAdd"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    add_all_show_music_api_show_music_all_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowMusicAddAll"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    show_music_audio_api_show_music_audio__video_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                video_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_show_music_closing_api_show_music_closing_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowMusicClosing"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    search_show_music_api_show_music_search_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowMusicSearch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    set_show_walkup_api_show_music_walkups_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowWalkUpSet"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_show_walkup_api_show_music_walkups__track_id__delete: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path: {
                track_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_show_music_api_show_music__track_id__delete: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path: {
                track_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    another_show_music_api_show_music__track_id__another_post: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path: {
                track_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    fetch_show_music_api_show_music__track_id__fetch_post: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path: {
                track_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    read_show_night_api_show_night_get: {
        parameters: {
            query?: {
                /** @description The screen asking */
                host?: string;
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    save_show_night_api_show_night_put: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowNightSave"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    show_ready_api_show_ready_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    read_show_remote_api_show_remote_get: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    send_show_remote_command_api_show_remote_commands_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowRemoteCommand"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    song_requests_api_show_requests_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    request_song_api_show_requests_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SongRequestCreate"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    remove_song_request_api_show_requests__request_id__delete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                request_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    draw_roulette_song_api_show_roulette_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowRouletteDraw"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_search_api_show_search_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowGuestSearch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_setlist_api_show_setlist_get: {
        parameters: {
            query?: {
                /** @description The phone asking */
                device?: string;
                /** @description The name the host called them by */
                name?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_sign_up_api_show_signups_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowSignUp"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    take_show_signups_api_show_signups_taken_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowSignupsTaken"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_change_song_api_show_signups__signup_id__put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                signup_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowSongChange"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_take_back_api_show_signups__signup_id__delete: {
        parameters: {
            query: {
                /** @description The phone asking */
                device: string;
            };
            header?: never;
            path: {
                signup_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_go_later_api_show_signups__signup_id__later_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                signup_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowSignUpLater"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    show_songs_api_show_songs_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    read_show_stats_api_show_stats_get: {
        parameters: {
            query?: {
                /** @description The show's room */
                room?: string;
                /** @description How many nights back, tonight included: 1 is tonight, 0 is everything */
                days?: number;
                /** @description How many minutes the asker's clock is ahead of UTC */
                tz?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    guest_sung_here_api_show_sung_here_get: {
        parameters: {
            query?: {
                /** @description The phone asking */
                device?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    search_show_videos_api_show_videos_search_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowVideoSearch"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    show_video_api_show_videos__video_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                video_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    fetch_show_video_api_show_videos__video_id__fetch_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                video_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    show_video_file_api_show_videos__video_id__file_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                video_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    mark_show_video_api_show_videos__video_id__mark_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                video_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ShowVideoMark"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    system_update_action: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
        };
    };
    upload_audio_track_api_upload_audio_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_audio_track_api_upload_audio_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    upload_background_api_upload_background_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_background_api_upload_background_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    upload_instrumental_api_upload_instrumental_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_instrumental_api_upload_instrumental_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    upload_audio_track_api_upload_track_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_audio_track_api_upload_track_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": unknown;
                };
            };
            /** @description Validation Error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HTTPValidationError"];
                };
            };
        };
    };
    whats_new_notes_api_whats_new_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WhatsNewNotes"];
                };
            };
        };
    };
    youtube_status_api_youtube_status_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["YouTubeStatus"];
                };
            };
        };
    };
}
