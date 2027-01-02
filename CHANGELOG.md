# Changelog

## [2.40.0](https://github.com/moseph333/karaoke-studio/compare/v2.39.0...v2.40.0) (2027-01-02)


### Features

* **cloud:** run vocal de-reverb on the Modal GPU ([974313e](https://github.com/moseph333/karaoke-studio/commit/974313e1c4d5db4ef4164eb3a5cd35394b1fc8a5))
* **dereverb:** dry a vocal stem for alignment checks ([b44d824](https://github.com/moseph333/karaoke-studio/commit/b44d824668c2592135523a70c41563aa9c56d584))
* **timing:** keep de-reverbed lyric timing only when it scores better ([01ca3de](https://github.com/moseph333/karaoke-studio/commit/01ca3de5c1bf863b1c1bf163804054423ccb39e1))
* **timing:** keep de-reverbed lyric timing only when it scores better ([4e7c0c0](https://github.com/moseph333/karaoke-studio/commit/4e7c0c07433f1bd06337b6d834787166e06d7adb))
* **tools:** compare lyric timing on cleaner vocal stems ([5612f6d](https://github.com/moseph333/karaoke-studio/commit/5612f6dbfc925f80b7ecd7be4fdea1a4df57318d))
* **tools:** compare lyric timing on three vocal stems ([744e1bd](https://github.com/moseph333/karaoke-studio/commit/744e1bd04698a03eeb628b45102b88619146ed85))


### Bug Fixes

* **library:** load the song store without importing the app ([6caea3b](https://github.com/moseph333/karaoke-studio/commit/6caea3ba90132487ae20c28a8199b2abfc3753bb))

## [2.39.0](https://github.com/moseph333/karaoke-studio/compare/v2.38.0...v2.39.0) (2027-01-01)


### Features

* **whats-new:** add a page of release notes ([52e529e](https://github.com/moseph333/karaoke-studio/commit/52e529e512dafe5d338f22a5f5f5ea041e3d5167))
* **whats-new:** serve parsed release notes from the changelog ([cc2d83a](https://github.com/moseph333/karaoke-studio/commit/cc2d83a4291d321f250d7db916d4cc5c74bac350))
* **whats-new:** show a banner when a newer version is running ([644cdd6](https://github.com/moseph333/karaoke-studio/commit/644cdd6af84422c5f11469e67bace28a98216e8d))
* **whats-new:** show new features as they land ([4da230a](https://github.com/moseph333/karaoke-studio/commit/4da230ad2bb01be82abddb144c95269a69a057b5))


### Bug Fixes

* **whats-new:** show the banner when the server reports a commit hash ([52ba68a](https://github.com/moseph333/karaoke-studio/commit/52ba68a64f670f94628b49b835c70dbf7441afa6))
* **whats-new:** treat a git describe as the newest changelog release ([9a12816](https://github.com/moseph333/karaoke-studio/commit/9a1281694bb92be734fd07ccdbd6662a51d68f19))

## [2.38.0](https://github.com/moseph333/karaoke-studio/compare/v2.37.0...v2.38.0) (2026-12-31)


### Features

* **auth:** add hashed karaoke request tokens ([1e5bbff](https://github.com/moseph333/karaoke-studio/commit/1e5bbff5142b61abf0c7947bef082ffb37aa24bc))
* **cloud:** let a deploy name its own Modal model volume ([9782e4c](https://github.com/moseph333/karaoke-studio/commit/9782e4cf6d26f15bb0731968ad1e8f1b53ff0e2d))
* **cloud:** run Stem Fission on the separation GPU ([914eaab](https://github.com/moseph333/karaoke-studio/commit/914eaabb165d7dbabc45585b84182276484e4029))
* **library:** label songs started by a karaoke request ([6544767](https://github.com/moseph333/karaoke-studio/commit/65447674e879483bcd65a91414a0e876ec9f2e21))
* **requests:** make a karaoke song from a plain-language request ([37df8f1](https://github.com/moseph333/karaoke-studio/commit/37df8f144dc96fb6ae9bd938073c8c8755f8aec6))
* **requests:** make a karaoke song from a plain-language request ([7305bcc](https://github.com/moseph333/karaoke-studio/commit/7305bccdc3195a52a02957161ae1e012e395f0d9))
* **stems:** add an optional Stem Fission separation worker ([cca958e](https://github.com/moseph333/karaoke-studio/commit/cca958eddf68b43989dddcf48acc218479448656))
* **stems:** let Balanced and Best opt in to Stem Fission ([1c33013](https://github.com/moseph333/karaoke-studio/commit/1c33013033c057209d027642f9e736ce03463538))
* **stems:** opt in Meta Stem Fission for Balanced and Best ([86d8717](https://github.com/moseph333/karaoke-studio/commit/86d8717cd2495992204a4a85cf70f7fc12c074f6))
* **stems:** send Stem Fission to Modal when the cloud GPU is on ([ff3ff12](https://github.com/moseph333/karaoke-studio/commit/ff3ff120340b4e95d44f53e3e65919dcb782a500))
* **tools:** compare Stem Fission in the separation benchmark ([a293acd](https://github.com/moseph333/karaoke-studio/commit/a293acdd0335da4a2c74c70997c2fc588db4c668))


### Bug Fixes

* **cloud:** install CUDA 12 cuBLAS so GPU transcripts can load ([24f51c8](https://github.com/moseph333/karaoke-studio/commit/24f51c8679936207c3110526f08c952e683e4314))
* **cloud:** install CUDA 12 cuBLAS so GPU transcripts can load ([48c3e27](https://github.com/moseph333/karaoke-studio/commit/48c3e27e71df1c6ca1b9cca888a2c975f54b16b5))
* **cloud:** pin the listening stack to the server constraints ([1184c9c](https://github.com/moseph333/karaoke-studio/commit/1184c9c696ccb8394e3cffe3c5444b352e366582))
* **cloud:** pin the listening stack to the server constraints ([8b540c4](https://github.com/moseph333/karaoke-studio/commit/8b540c4c39eb37a7d9341260bce5769ca5072a08))
* **requests:** finish make_video requests after the studio render ([0f50452](https://github.com/moseph333/karaoke-studio/commit/0f504522bbae660f2450923e54c5878772cbf3b1))
* **requests:** settle unfinished karaoke requests after a restart ([dd5692a](https://github.com/moseph333/karaoke-studio/commit/dd5692a83819f3751e2cbc94ffdb790e28d7c825))
* **requests:** settle unfinished karaoke requests after a restart ([a3dc0d9](https://github.com/moseph333/karaoke-studio/commit/a3dc0d90840d05c2a9692cd9bf07bb7cff9ef625))

## [2.37.0](https://github.com/moseph333/karaoke-studio/compare/v2.36.0...v2.37.0) (2026-12-24)


### Features

* **reports:** keep feedback and browser errors in a bounded local store ([df05818](https://github.com/moseph333/karaoke-studio/commit/df05818246dd9f4fcc70f60b9d99f6e233f7acde))
* **reports:** offer Send feedback from Help and failure notices ([834aa10](https://github.com/moseph333/karaoke-studio/commit/834aa10716c45f7366e1af718ea831695a08c4e3))
* **reports:** send browser errors from the page to this server ([df19304](https://github.com/moseph333/karaoke-studio/commit/df19304284b5cdbe2c8921c66a12159d24e9c4a7))
* **reports:** take feedback and browser errors from each sign-in ([ae9521f](https://github.com/moseph333/karaoke-studio/commit/ae9521f4265cb5bbd0a54f337ae69868ed3e65c0))
* **show:** a night that holds ([fbc4f27](https://github.com/moseph333/karaoke-studio/commit/fbc4f27be2b0c8e17700e603a09f887ce892acb2))
* **show:** check the night before the doors open ([716db8c](https://github.com/moseph333/karaoke-studio/commit/716db8cb0755b05f25e1ce211776dacc240295fe))
* **show:** keep a broken host-screen section from stopping the song ([a42ee1b](https://github.com/moseph333/karaoke-studio/commit/a42ee1ba5fc8ce99ab55408f49b8ba522a8fde7b))
* **show:** replace a singer's video from the phone remote ([0cfb1ad](https://github.com/moseph333/karaoke-studio/commit/0cfb1ad6ccd053e54b2d471d12163577a4b41dbe))
* **show:** while a show is on, song-making runs one job at a time ([3dec305](https://github.com/moseph333/karaoke-studio/commit/3dec305683c5df7b7e6a278596cbe975251e0c54))
* **stats:** list feedback and browser errors on Server stats ([62d7cf0](https://github.com/moseph333/karaoke-studio/commit/62d7cf068d498f679d013f7911ce93ef55804b72))
* **stats:** show reports on Server stats and let the owner dismiss them ([04e7803](https://github.com/moseph333/karaoke-studio/commit/04e78031f1a5045675f546f5d8c13d3bb705adea))


### Bug Fixes

* **reports:** keep the feedback dialog out of the first-screen script ([39458e0](https://github.com/moseph333/karaoke-studio/commit/39458e03cd7f24d140005e5c52ae8f7c4d377fe8))
* **show:** a late undo does not count a song twice ([d4051ce](https://github.com/moseph333/karaoke-studio/commit/d4051ce6d957919d09c56fb8e3f4c25f640bb410))
* **show:** a video that never starts falls back to the server copy ([8b8c0c2](https://github.com/moseph333/karaoke-studio/commit/8b8c0c2ed93ccf46c4e5d19e5298d90243f9f6ae))
* **show:** keep a covered host window answering from a worker clock ([d83f2c3](https://github.com/moseph333/karaoke-studio/commit/d83f2c352c1232cc104e13395da29463231960b1))
* **show:** keep house music down until the applause meter finishes ([5f312db](https://github.com/moseph333/karaoke-studio/commit/5f312db47ad4d7c9c6ea4b76ffb48ba95e8aeb64))
* **show:** keep the room's host across a server restart ([eccd114](https://github.com/moseph333/karaoke-studio/commit/eccd114a496159366df628249e7ebaa2338a6d47))
* **show:** let job-slot tests use a semaphore double ([9d20b9b](https://github.com/moseph333/karaoke-studio/commit/9d20b9bd59ec57df5b42c04ac9157ee809fba57f))
* **show:** say a refused night save in words and time out a hung one ([1b35560](https://github.com/moseph333/karaoke-studio/commit/1b35560ed70e5baf58fbe9b8d326841686beaa11))
* **show:** size guest limits for a room of forty phones ([b6f7a1f](https://github.com/moseph333/karaoke-studio/commit/b6f7a1fb0e66d4e4dc362c45c88a698074a138dc))

## [2.36.0](https://github.com/moseph333/karaoke-studio/compare/v2.35.0...v2.36.0) (2026-12-24)


### Features

* keep lyric and mix work from being lost ([9deed1e](https://github.com/moseph333/karaoke-studio/commit/9deed1e23ae526c3634da61635f70778147f454c))

## [2.35.0](https://github.com/moseph333/karaoke-studio/compare/v2.34.0...v2.35.0) (2026-12-23)


### Features

* a song that cannot start says why, and youtube trouble is survivable (roadmap phase 2) ([3d21f5e](https://github.com/moseph333/karaoke-studio/commit/3d21f5ebd3f6b67b80e05734e6b93a201928fdab))
* **cloud:** a daily ceiling on cloud time, as a server setting ([e303b63](https://github.com/moseph333/karaoke-studio/commit/e303b639d282ba359c0570c89753e4b31ab35927))
* **cloud:** the modal app carries a version the server reads ([62d1368](https://github.com/moseph333/karaoke-studio/commit/62d13688172f6e3ae8d498a4c8a02bc88b11532c))
* **intake:** a song picked from a list has its name from the start ([89b17c3](https://github.com/moseph333/karaoke-studio/commit/89b17c34c55c9caced90f197c9ba65a71def2633))
* **intake:** a song waiting behind other songs says so, with a time ([139d9f0](https://github.com/moseph333/karaoke-studio/commit/139d9f0ef2c693485983baa80b4b488f07086fca))
* **intake:** an uploaded song is tried again from the file the server kept ([d3f403b](https://github.com/moseph333/karaoke-studio/commit/d3f403b14fccfd6ac335ca909d8ec70ac753e9c7))
* **intake:** find another upload from a song that failed ([a75a48f](https://github.com/moseph333/karaoke-studio/commit/a75a48f6406e4beefec8d76d96ae1abc0bbee191))
* **intake:** the failed screen offers try again only where it can work ([5909b8f](https://github.com/moseph333/karaoke-studio/commit/5909b8f0bc40ec78d3c5137d258f051b6e13d6ed))
* **intake:** the waiting, failed and cancelled screens name the song ([5195a07](https://github.com/moseph333/karaoke-studio/commit/5195a0700fdbb4a1e98a93e8a072b3bf68730fa3))
* **lyrics:** the check-up and the lyric search say when the lyric sites did not answer ([e66f1cb](https://github.com/moseph333/karaoke-studio/commit/e66f1cb9b6a099df78c4b29cfda651e20150e693))
* **stats:** server stats says when the cloud app is older than the server ([4bec4e4](https://github.com/moseph333/karaoke-studio/commit/4bec4e46c51330dfb76af8581b2b858f20d2fe6a))
* **stems:** the check-up says why the stems fell back, with make the stems again ([4a88633](https://github.com/moseph333/karaoke-studio/commit/4a886332f55ca1becc72e8af38767b9bf3213660))


### Bug Fixes

* **albums:** songs picked from an album are made two at a time ([ca34a6a](https://github.com/moseph333/karaoke-studio/commit/ca34a6a3da8f1b7b1510191a286cfc8bdbc44926))
* **intake:** a download that trickles is stopped at a deadline ([4461a08](https://github.com/moseph333/karaoke-studio/commit/4461a08dcdbcfc8e076c858445bb3abbc02d8c98))
* **intake:** a queued song stops waiting for a slot when it is cancelled ([873a165](https://github.com/moseph333/karaoke-studio/commit/873a165b359a7a2cd562741f7a61ff2852adec2e))
* **intake:** a quiet server is measured on the page's own clock ([8f4413d](https://github.com/moseph333/karaoke-studio/commit/8f4413d97875f6149416d533008635bd1485cfc4))
* **intake:** a refused retry is said on the failed screen ([34f02e9](https://github.com/moseph333/karaoke-studio/commit/34f02e97476568ba3131d0c294333f67fe5d7dad))
* **intake:** a song started again keeps its name ([0b2f5ac](https://github.com/moseph333/karaoke-studio/commit/0b2f5ac5a9e6e7bcc893065a651e21c36f5d525c))
* **intake:** album songs and uploads start again after a restart ([9296ea3](https://github.com/moseph333/karaoke-studio/commit/9296ea3adfb09074d5a4a6b29961939bb2f1db2e))
* **intake:** no "try again with fast" after fast itself failed ([ac43e36](https://github.com/moseph333/karaoke-studio/commit/ac43e36598cfc5cb425a0da65aa0769b05d4c6f6))
* **intake:** plain reasons for an unavailable video, a 403 and a failed search ([dee5653](https://github.com/moseph333/karaoke-studio/commit/dee5653fe35546262e27878eb892eaf1c97a9708))
* **intake:** the heartbeat keeps moving through the gpu wait, the upload and the listening ([9db66e4](https://github.com/moseph333/karaoke-studio/commit/9db66e4211062f635f5d1adb5d93eeb0d54ad34e))
* **lookup:** an accent the catalog or the upload drops no longer rejects a song ([1871e52](https://github.com/moseph333/karaoke-studio/commit/1871e5280744670efbb244e620805cdfa9c48c72))
* **lookup:** an artist named like a version word matches its own uploads ([08068de](https://github.com/moseph333/karaoke-studio/commit/08068de36af37327ee3e1dd7da002ed0db7e48be))
* **lyrics:** a lyric site that did not answer is told apart from a song with no lyrics ([42d38aa](https://github.com/moseph333/karaoke-studio/commit/42d38aaa2568a972e607a33dea9968459e3d9173))
* **lyrics:** lyric sites that did not answer are asked once more ([2c473ec](https://github.com/moseph333/karaoke-studio/commit/2c473ec6b924e73c95c9d8d7b3bfb7b3df29eab6))
* **show:** a house-music fetch stops when youtube starts refusing ([9f2dbdf](https://github.com/moseph333/karaoke-studio/commit/9f2dbdfeda288f041c1584803bceccae1f7edeb1))
* **stems:** a cloud gpu that refused a song is skipped for 5 minutes, not 30 ([cf5b3fd](https://github.com/moseph333/karaoke-studio/commit/cf5b3fdbc089c14c0afdf0b33ebe44d35e80fa36))
* **stems:** a cloud job that was refused is sent once more before the song falls to fast ([49435fa](https://github.com/moseph333/karaoke-studio/commit/49435fa76123724d1509a95a2932690d7c9c84b2))
* **updates:** yt-dlp's nightly build is tried while youtube fails ([ff51e30](https://github.com/moseph333/karaoke-studio/commit/ff51e30e214cbb23eff1eca0480070fb6ac909d3))
* **youtube:** downloads are paced and stop at a bot check or a 429 ([5231247](https://github.com/moseph333/karaoke-studio/commit/5231247828a283f41a9f91bd623e65790ac0e1f1))
* **youtube:** one song's blocked uploads count as one failure ([2cae383](https://github.com/moseph333/karaoke-studio/commit/2cae383eb116f27df12a7674fecd1a4040ab78d0))

## [2.34.0](https://github.com/moseph333/karaoke-studio/compare/v2.33.0...v2.34.0) (2026-12-23)


### Features

* **alerts:** tell the owner when a friend's song fails ([39f54db](https://github.com/moseph333/karaoke-studio/commit/39f54dbc869fdcbf60c4e817c1d8f5d06319e695))
* **alerts:** tell the owner when the disk is getting low, before songs are refused ([dc7bac3](https://github.com/moseph333/karaoke-studio/commit/dc7bac3fb3b16fc001627ada3da82406dca5c23d))
* **auth:** believe X-Forwarded-For only from the proxies FORWARDED_TRUSTED_PROXIES names ([e7ce691](https://github.com/moseph333/karaoke-studio/commit/e7ce691c20aec0e41b92585be21bbc2b4096b414))
* failures reach the owner, and friends cannot break things (roadmap phase 1) ([13bda5c](https://github.com/moseph333/karaoke-studio/commit/13bda5c3f9803b3d8027c1cf5277fc980380de11))
* **library:** a deleted song is kept in a bin for a week, where the owner can bring it back ([b66bb0b](https://github.com/moseph333/karaoke-studio/commit/b66bb0b1b629f4d5c663abd56782ceab6b28c2da))
* **logs:** keep the server's log in the data folder, where an update leaves it ([2a2da79](https://github.com/moseph333/karaoke-studio/commit/2a2da7949a64744c7f5ae11eb47362b483d86110))
* **sign-in:** show the passphrase with a button beside it ([eafae26](https://github.com/moseph333/karaoke-studio/commit/eafae26eca4badaf5abea6f439ff33440907e1c1))
* **stats:** say whose song failed, at which step and why, and which came out with less ([ade3fb5](https://github.com/moseph333/karaoke-studio/commit/ade3fb5566c547b723b1d528cb00a6d7015aa631))
* **stats:** the Server stats page says whether alerts are on, and sends a test ([1850e94](https://github.com/moseph333/karaoke-studio/commit/1850e942077da0ba964423db785e58f397311c57))
* **updater:** look at the free space, and prune Docker's build cache, before a build ([72fcad3](https://github.com/moseph333/karaoke-studio/commit/72fcad3b43e409790c06f8365ce749f28dc4276f))
* **updater:** say once when CI holds a commit back, and once per build that fails ([15db776](https://github.com/moseph333/karaoke-studio/commit/15db77670ffd4074992c78dad5202ad1ac0a70d2))
* **updater:** the updater reports in, and silence alerts the owner ([3b9a7f7](https://github.com/moseph333/karaoke-studio/commit/3b9a7f7001cbb614ce7f4a318852b34ed89e187b))


### Bug Fixes

* **achievements:** a visitor without a nickname is not credited with the songs others made ([dab2beb](https://github.com/moseph333/karaoke-studio/commit/dab2bebad453ff4545edc95dec99888b069ad220))
* **disk:** a full disk tells a guest to tell the owner, and alerts the owner ([4a882b7](https://github.com/moseph333/karaoke-studio/commit/4a882b7fcbc53f12785a370ad009045760f02931))
* **health:** the health check answers 503 while the library could not be read ([2b6d16f](https://github.com/moseph333/karaoke-studio/commit/2b6d16fb2fdcd32631f8f4710daa97bc3b9bf839))
* **library:** a library that cannot be read is not overwritten by an empty one ([4cc9711](https://github.com/moseph333/karaoke-studio/commit/4cc97115055abe787879122d39f978eff43a662b))
* **library:** a song is renamed and deleted only by its maker, or by the owner ([ecf7547](https://github.com/moseph333/karaoke-studio/commit/ecf7547a29369b85aaca67264903fb96e6635b4e))
* **library:** fetch a cover once, as it comes into view, in safari ([562bf3c](https://github.com/moseph333/karaoke-studio/commit/562bf3cfa1e269ff5d9583aa7b0842244c29c323))
* **sheet:** offer to draw the sheet again when a saved change could not be drawn ([865bb43](https://github.com/moseph333/karaoke-studio/commit/865bb4312c0e2f83411592da6bd2567c4127d628))
* **sheet:** read the chords again whenever "Fix the chords" is switched on ([f0e72e5](https://github.com/moseph333/karaoke-studio/commit/f0e72e54c05df2a014f4314dc44b1f151bbd1a1f))
* **sheet:** two chord sheet fixes that missed [#165](https://github.com/moseph333/karaoke-studio/issues/165) ([3e7da0d](https://github.com/moseph333/karaoke-studio/commit/3e7da0d0673853d2a2146ef6bd21ffd3392d1c09))
* **sign-in:** say the server did not answer while it restarts, not "Incorrect passphrase" ([34cb5b9](https://github.com/moseph333/karaoke-studio/commit/34cb5b959b326038d027a11019df16de7a2f9ca1))
* **sign-in:** say under the dimmed button what it is waiting for ([dabc784](https://github.com/moseph333/karaoke-studio/commit/dabc784850a2576c206db11ad2854f5757e8c550))
* **updater:** --force waits for a karaoke night, and --force-during-show does not ([6cc5350](https://github.com/moseph333/karaoke-studio/commit/6cc5350e2890a82fe63252a709e6111d0adeef55))
* **updates:** only the owner is offered Update now, and only the owner can start one ([9e803d1](https://github.com/moseph333/karaoke-studio/commit/9e803d13af1ba78039b5c3cec7cdf3f2f9ae1c14))

## [2.33.0](https://github.com/moseph333/karaoke-studio/compare/v2.32.0...v2.33.0) (2026-12-17)


### Features

* **show:** ask a guest whether the singer already under their name is them ([859dac5](https://github.com/moseph333/karaoke-studio/commit/859dac50907b569553c110edc1e6609f4f915772))
* **show:** ask a phone whose name somebody else is singing under tonight ([2c1e077](https://github.com/moseph333/karaoke-studio/commit/2c1e0771ae08d04f0adf441f42567d397410299c))
* **show:** ask at the door when two singers have the same name ([95a4e82](https://github.com/moseph333/karaoke-studio/commit/95a4e82e5241e729beb2309f0d852d8fb437e72f))
* **show:** let only the show sign-in run a night where the server has a show passphrase ([b3107bc](https://github.com/moseph333/karaoke-studio/commit/b3107bc8580acfd16dcfd05c9b29c1114bf84296))
* **show:** let only the show sign-in run a night where the server has a show passphrase ([c7980b5](https://github.com/moseph333/karaoke-studio/commit/c7980b503f8e1b603919a4bfc7aa812a49d69e5d))
* **show:** rename a waiting singer from the phone remote ([d5c46b6](https://github.com/moseph333/karaoke-studio/commit/d5c46b6988ae4c9aad580aa77181e5434f766e4e))
* **show:** rename a waiting singer from their row ([35e4401](https://github.com/moseph333/karaoke-studio/commit/35e4401a3bcb902266229a1eb226b4def711c8e9))
* **show:** say in add a singer when the name is already in tonight's show ([a602674](https://github.com/moseph333/karaoke-studio/commit/a6026742a35be9f9444ed01110c09422a650f477))


### Bug Fixes

* **show:** bring the guest's name question into view and settle its look ([9b55ebb](https://github.com/moseph333/karaoke-studio/commit/9b55ebbb9d5c82a7a40d3cceaec6a069c5395c69))
* **show:** keep a song a karaoke night needs from being deleted or re-made ([81eb2f5](https://github.com/moseph333/karaoke-studio/commit/81eb2f5500559375a457f3d93cb203953316ed2d))
* **show:** keep a song a karaoke night needs from being deleted or re-made ([0dc1684](https://github.com/moseph333/karaoke-studio/commit/0dc1684bd04dd4aad88768a4380eb534b546e775))
* **show:** keep every button of a queue row on screen and rename one singer ([47a6cba](https://github.com/moseph333/karaoke-studio/commit/47a6cba2ff786e92b88fa721fc97650cc7936adb))

## [2.32.0](https://github.com/moseph333/karaoke-studio/compare/v2.31.0...v2.32.0) (2026-12-17)


### Features

* **checkup:** offer parts by voice when a new song sounded like two voices ([6cb621c](https://github.com/moseph333/karaoke-studio/commit/6cb621c445485cfb1f7fa9d7c7d72e3653deb5fa))
* **chords:** detect a song's chords again from Audio mix ([a549ebb](https://github.com/moseph333/karaoke-studio/commit/a549ebbd539e837241f2d5a3410abed3ad396eb4))
* **chords:** read the song's key from its chords ([2d95509](https://github.com/moseph333/karaoke-studio/commit/2d95509ef0108bb7ef74c20628e2778603f5f9c1))
* **chords:** set the song's key by hand ([c1e87c7](https://github.com/moseph333/karaoke-studio/commit/c1e87c71f11bc7c39c583723d9a6d7dfda0985e9))
* **sheet:** a chord and lyric sheet page that reads on a phone, prints and can be fixed by hand ([c2cdbe3](https://github.com/moseph333/karaoke-studio/commit/c2cdbe31462153d40f5cac9d769a8cdc22f21f83))
* **sheet:** a sheet page to read on a phone or tablet, print, or save as a PDF ([77851ec](https://github.com/moseph333/karaoke-studio/commit/77851ecaa220c08ff4cfd7159d73b6cb187ce37f))
* **sheet:** fix chords by hand on the sheet: rename all of one name, remove, add and move ([f2a9576](https://github.com/moseph333/karaoke-studio/commit/f2a9576c34f61eeae9b50d89aedf61e57bea39cf))
* **sheet:** one sheet model on the server, and the text download written from it ([3d9470c](https://github.com/moseph333/karaoke-studio/commit/3d9470c6b8712eb648df833ea8896e983044c840))
* **sheet:** open the sheet from the chord bar, from Export and from the palette ([73836e0](https://github.com/moseph333/karaoke-studio/commit/73836e02c201c2e67401e99095fe84ca13e72a70))
* **show:** add phone sign-ups to the line by themselves in a new room ([5f475b8](https://github.com/moseph333/karaoke-studio/commit/5f475b8c1aa3fb0525bc36d1d0566032d4c4293e))
* **show:** ask a browser new to the server whose show it is, and give a friend their own ([571709f](https://github.com/moseph333/karaoke-studio/commit/571709f85b934ac6bebcbc4fca25bbdbacc35a9f))
* **show:** pick another video for a singer whose video cannot be played ([2f8dafe](https://github.com/moseph333/karaoke-studio/commit/2f8dafe772a9d7d510fac367ab42512dc544baf1))
* **timeline:** set a song back to one singer in one press ([6ef789d](https://github.com/moseph333/karaoke-studio/commit/6ef789dfd5b0c97da8ea22b2dfa1d8fb90434878))


### Bug Fixes

* **chords:** cleaner chords, the key read from them, and names a player trusts ([fc2a216](https://github.com/moseph333/karaoke-studio/commit/fc2a216fc5b7bf7ea337376e9642ce4a77e1b702))
* **chords:** hear the bass, write sevenths only on evidence and follow one path through the song ([08355e9](https://github.com/moseph333/karaoke-studio/commit/08355e98943631863c63aca64bfadf6c8114e31c))
* **chords:** spell a moved song's chords the same on the stage, in the video and on the sheet ([c63a721](https://github.com/moseph333/karaoke-studio/commit/c63a7219633a895b184e06c6a49e524647423f06))
* **chords:** store a chord edited while the key is moved as the chord that was typed ([0aec091](https://github.com/moseph333/karaoke-studio/commit/0aec0917727c181176e2a96e8a8649c72299a663))
* **chords:** write the chords of a flat key with flats ([d046768](https://github.com/moseph333/karaoke-studio/commit/d0467681f6cfa6ed0585a40ff931828e941a1701))
* **parts:** count two voices only when each sings a real share of the lines ([8c221ec](https://github.com/moseph333/karaoke-studio/commit/8c221ec0088174ccbb1eb3c898f62e7290639e4a))
* **parts:** forget the voices heard when the lyrics or the vocals are replaced ([1296abf](https://github.com/moseph333/karaoke-studio/commit/1296abf6846ecba09523fe2a25ca82f9fe95f2f9))
* **parts:** leave a new song with one singer, and only note the voices heard ([89e7d8f](https://github.com/moseph333/karaoke-studio/commit/89e7d8fd05ef6cbefb3599b0af0682126f1afe88))
* **sheet:** ask once when leaving for the sheet with unsaved lyric edits ([b9bb374](https://github.com/moseph333/karaoke-studio/commit/b9bb374be943de6870eccb3863359c5578ee558d))
* **sheet:** keep a chord played in a short pause on the sheet ([274461f](https://github.com/moseph333/karaoke-studio/commit/274461f922b622d8234b47cdb5f3f55a39d572c5))
* **sheet:** keep the undo step when an Undo cannot be saved ([9c25cd9](https://github.com/moseph333/karaoke-studio/commit/9c25cd92942a34a9ab48ecac5024422705250ad6))
* **sheet:** offer "one word earlier" and "later" only where the chord can go ([2b27914](https://github.com/moseph333/karaoke-studio/commit/2b2791468d9092e7806e27e7f696bd80ddd3f233))
* **sheet:** take no press on the old sheet while the changed one loads ([2e45bd5](https://github.com/moseph333/karaoke-studio/commit/2e45bd51a5b0c1e04a2dee160f0a67802e7a330d))
* **sheet:** take up chords changed elsewhere when the page is come back to ([a35c969](https://github.com/moseph333/karaoke-studio/commit/a35c9699972c73fa31691fecce45095eb4809ed3))
* **sheet:** write the capo's shapes on a sheet that is moved down ([a4567d0](https://github.com/moseph333/karaoke-studio/commit/a4567d038d01a70d45ee419cd5875a1fd4eea187))
* **show:** a guest's phone: songs the host did not keep, videos that cannot play, typed addresses, and what is said while waiting ([ea0f3b8](https://github.com/moseph333/karaoke-studio/commit/ea0f3b81e0296aa76deaccc6f78ddd49ab10d26b))
* **show:** a host's first night: video copies, taking a show, a slow open, and what is said up front ([34d4e59](https://github.com/moseph333/karaoke-studio/commit/34d4e59c416b027b51afacbbe1d6f96415c6421f))
* **show:** ask before taking a running show, and never take one by itself in mid-song ([d6cf30d](https://github.com/moseph333/karaoke-studio/commit/d6cf30d227c17ebd2362b4e8a39a4e60c67712f6))
* **show:** ask before the host screen is left in mid-song ([b84ec00](https://github.com/moseph333/karaoke-studio/commit/b84ec0093c67d4ff629c8927f2ed6896368262f8))
* **show:** ask once when leaving for the show with unsaved lyric edits ([3abe798](https://github.com/moseph333/karaoke-studio/commit/3abe798c075e1a8738cfe757029d9479b42bcccf))
* **show:** ask once when leaving for the show with unsaved lyric edits ([f6a454b](https://github.com/moseph333/karaoke-studio/commit/f6a454b0620e51299edb213591c775c5680ebc19))
* **show:** ask the server for the copy again when "Try again" is pressed ([0d3832d](https://github.com/moseph333/karaoke-studio/commit/0d3832d0106b2fc956e9bebe3e75b3846481b338))
* **show:** bring sign-up by phone back when the server answers late, without stopping the song ([aa8201a](https://github.com/moseph333/karaoke-studio/commit/aa8201a2f3eeddeeb99bc6535ad19bd3797f14b5))
* **show:** count the phone sign-ups that "Start a new night" clears ([0b0bf5f](https://github.com/moseph333/karaoke-studio/commit/0b0bf5f31f31109c42835ebce49ce0da81eba117))
* **show:** fetch the copy for the singer on stage first, and cut a download that hangs ([7a762b0](https://github.com/moseph333/karaoke-studio/commit/7a762b066ca1e5e290418d13a6cb474070346bb6))
* **show:** keep a room's sign-up settings when the server answers late ([40e7098](https://github.com/moseph333/karaoke-studio/commit/40e70982357f07acabde2968d43c8303b6dbe850))
* **show:** lead a join address typed as a path to the sign-up page ([60563a8](https://github.com/moseph333/karaoke-studio/commit/60563a8c156dffafef3947e2bd436c78c27b7ab8))
* **show:** offer "Pick another video" while a copy is fetched for the singer on stage ([099f6d3](https://github.com/moseph333/karaoke-studio/commit/099f6d373a1faf07fdb759a21cc9a6e5b420821d))
* **show:** read a join code typed with a space or a dash, and let a wrong one be typed again ([4c268e7](https://github.com/moseph333/karaoke-studio/commit/4c268e7d2d681c355393296a7a7634ac42380052))
* **show:** say "You are first", not "You are up", before the singing has begun ([96a1167](https://github.com/moseph333/karaoke-studio/commit/96a1167054b607c2d69afb7d4556d3e39cafc6c2))
* **show:** say how a sign-up waits for the host without a word about tickets ([7400fe2](https://github.com/moseph333/karaoke-studio/commit/7400fe2908001010ceef3f72725e332a54f4e056))
* **show:** say on the sign-up switch that turning it off blinds the phones, and to call last call ([04c09b9](https://github.com/moseph333/karaoke-studio/commit/04c09b9e51442aea3182564d0c4b3e9b3adbd086))
* **show:** say that the phone remote opens without a passphrase where the studio has none ([d9a82a5](https://github.com/moseph333/karaoke-studio/commit/d9a82a5efe4cd0b811226c5122a67ac15a9a70a1))
* **show:** say to open the stage window first, and that the TV is this computer's screen ([4016bd1](https://github.com/moseph333/karaoke-studio/commit/4016bd142b4c4868a3ce05f64c7caaea6055055d))
* **show:** say when YouTube is refusing the server, and what still works tonight ([a834686](https://github.com/moseph333/karaoke-studio/commit/a834686e7d94bb875dd865478413f92ab2689013))
* **show:** show a copy the server would not start as failed, not as on its way ([924f2c4](https://github.com/moseph333/karaoke-studio/commit/924f2c4c3eda349d9ac3daf3d09b66e4dc497875))
* **show:** stop offering guests videos that cannot play, and tell a phone when its video will not ([2fb60c1](https://github.com/moseph333/karaoke-studio/commit/2fb60c10fe3cbd7469ab8e1ab837f0797dc6bc00))
* **show:** stop the remote's "Starting" spinner when no host screen answers ([dc75ac6](https://github.com/moseph333/karaoke-studio/commit/dc75ac6141fabb596706d5e666c07bacdf5e98c1))
* **show:** take "You are signed up" off a guest's phone when no song of theirs is left ([f4aed74](https://github.com/moseph333/karaoke-studio/commit/f4aed74291b4fc313f99919a9b13907309884d07))
* **show:** tell a guest in words when the host did not keep their song ([755d152](https://github.com/moseph333/karaoke-studio/commit/755d152ef62ecd67229b1cdddb9ee50460b4bd53))
* **show:** tell a guest when no host screen is running, without flashing it on a blip ([d6454f8](https://github.com/moseph333/karaoke-studio/commit/d6454f8ed3618e70c7c76b4683bac7af207b9c7b))
* **show:** tell a host on a phone that a show runs from a computer, and offer the remote ([1732b67](https://github.com/moseph333/karaoke-studio/commit/1732b676fc97b6ee0d44a0c9afc0c18b033e3224))
* **show:** tell a host who types the show passphrase at the studio's sign-in where it works ([ccf61e7](https://github.com/moseph333/karaoke-studio/commit/ccf61e79aac208da61d468bbd3f98e69e2c98714))

## [2.31.0](https://github.com/moseph333/karaoke-studio/compare/v2.30.0...v2.31.0) (2026-12-16)


### Features

* **intake:** count the time left down on the processing screen ([3043b0d](https://github.com/moseph333/karaoke-studio/commit/3043b0d4319a0eacaab87895cebd3b459527b378))
* **intake:** estimate each step of a song from the songs made here ([b3cb09b](https://github.com/moseph333/karaoke-studio/commit/b3cb09b4846dac9ec19ac74cb4b7c7f8e873a5ff))
* **intake:** show the time left of the whole song while it is made ([5df5b9f](https://github.com/moseph333/karaoke-studio/commit/5df5b9f84568f8f92e6ac60cb83a668a675e3c7b))
* **stems:** give a separation's time left from this server's own songs ([02be35f](https://github.com/moseph333/karaoke-studio/commit/02be35fef80a78ab4018506d3908e8dd97271e07))


### Bug Fixes

* **a11y:** draw every focus mark at full strength and 2 px or more ([5af24d8](https://github.com/moseph333/karaoke-studio/commit/5af24d871ce2a3238b300c99866dc09e961e6c97))
* **a11y:** keep a focused control clear of the pinned bars and the player ([4ec21c6](https://github.com/moseph333/karaoke-studio/commit/4ec21c698a2609bbcd817da237ee5db925a846f5))
* **a11y:** move the focus when a song being made changes screen ([ac87132](https://github.com/moseph333/karaoke-studio/commit/ac87132f9d519ad346770935f067bc08250a7fb8))
* **a11y:** say a copy's outcome and two notices that appear by themselves ([ebccabf](https://github.com/moseph333/karaoke-studio/commit/ebccabfd92163711e751735996d34080f53bfa10))
* **a11y:** set no text smaller than 13px ([6160e3a](https://github.com/moseph333/karaoke-studio/commit/6160e3ab9aef7917891b1d8b0854d31bc6ab3517))
* **a11y:** show focus on every text field with the buttons' ring ([d508738](https://github.com/moseph333/karaoke-studio/commit/d508738b04bf331caac4d945d8882d311e533742))
* **admin:** never save a number the settings field does not show ([eba7e79](https://github.com/moseph333/karaoke-studio/commit/eba7e79011e6e10a20cd95ec25b2858f7de01362))
* **album:** title the tab "Pick songs" while an album waits for a choice ([eed417d](https://github.com/moseph333/karaoke-studio/commit/eed417df0855ccc57cd18152b403d303d4936405))
* **chords:** return the keyboard to the pencil when a chord edit ends ([92ee7c7](https://github.com/moseph333/karaoke-studio/commit/92ee7c7521c3d062021a8f4e9ccfa6fa694d359e))
* **dialogs:** let only the dialog on top answer Tab and Escape ([d3cc1d6](https://github.com/moseph333/karaoke-studio/commit/d3cc1d65e533e0a9db4388875b107d5684b66d00))
* **edit:** say which detail is missing under its field ([9e3546f](https://github.com/moseph333/karaoke-studio/commit/9e3546fba065c0b2ca5494f3e6b94d01d4e6a8d3))
* **errors:** put the crash screen in plain words and announce its summary ([3283f9d](https://github.com/moseph333/karaoke-studio/commit/3283f9da6ce8afc0502973be58d3df4f5b1e4891))
* **export:** move the keyboard to the video heading when its buttons change ([a5d07bc](https://github.com/moseph333/karaoke-studio/commit/a5d07bc576e429fa991fbae3e75f7f5f6af9c6ba))
* **export:** name the lyric choice by the words printed beside it ([fbc61b3](https://github.com/moseph333/karaoke-studio/commit/fbc61b36b0c0c2d66c222e56705208dfd8d1d574))
* **export:** show focus on the option boxes in a contrast theme ([5a044a9](https://github.com/moseph333/karaoke-studio/commit/5a044a97678e37a687dbcf54c80fc8cb5da575d1))
* **export:** start a render once, however often the button is pressed ([5fdae58](https://github.com/moseph333/karaoke-studio/commit/5fdae58dadee5837b150e5563348e9f74c88402c))
* **help:** lead from a failed song to the list of fixes ([924faf3](https://github.com/moseph333/karaoke-studio/commit/924faf34e204a88ecb7d79ceb8953678e7117bc9))
* **help:** open Help on what the studio can do where there is no keyboard ([86a2e33](https://github.com/moseph333/karaoke-studio/commit/86a2e3381f49a0fb2df07306a4d67deefafff7bf))
* **help:** show keyboard focus on the tab panels and inside the tabs ([fcad434](https://github.com/moseph333/karaoke-studio/commit/fcad434b979f5ae26dda6fa952b52b02d983bfe0))
* **home:** keep the keyboard among the search results after their buttons ([b35ad23](https://github.com/moseph333/karaoke-studio/commit/b35ad2307870dfa775160d7280decce260763502))
* **home:** say why a link was refused under the search box ([8781250](https://github.com/moseph333/karaoke-studio/commit/878125002d1462b1a586ea5197234ca2b72b6726))
* **join:** give up a guest's request after half a minute, and say so ([eebda38](https://github.com/moseph333/karaoke-studio/commit/eebda380e13e57b3464d690aa91eee5301c2fa69))
* **join:** tell a guest the page must stay open, and put their turn in the tab's title ([dd36a2b](https://github.com/moseph333/karaoke-studio/commit/dd36a2b0b5e58436453347abff1413608c06a857))
* **library:** give a long title two lines on a phone, and all of it when deleting ([f87f187](https://github.com/moseph333/karaoke-studio/commit/f87f18746bae68fef255ad0d8de37c291a6f3c85))
* **library:** give the library's clear button a name of its own ([ddef4b1](https://github.com/moseph333/karaoke-studio/commit/ddef4b1972177b5dc6212ecca4dc55146bb09808))
* **library:** keep the keyboard's place when a song is deleted ([6bf1852](https://github.com/moseph333/karaoke-studio/commit/6bf1852819fadf9e6e6b6c9851308cd53d4551d7))
* **loop:** ask before removing a song's loop ([7c7ebb8](https://github.com/moseph333/karaoke-studio/commit/7c7ebb8cebdd85cd5d55d094068a5428c1181eff))
* **lyrics:** ask before new lyrics replace lines timed by hand ([471c37a](https://github.com/moseph333/karaoke-studio/commit/471c37ab0dc8f7fe330e35e06dd272bb65d8b925))
* **mix:** say when a key or vocal change was not applied ([06aea31](https://github.com/moseph333/karaoke-studio/commit/06aea31f5f7646e69dbef50d5797fd856f2f5ee8))
* **practice:** return the keyboard to the Practice button when practice is left ([cc0ffa8](https://github.com/moseph333/karaoke-studio/commit/cc0ffa855a630bebcf02a8f6f9d7969000394bd8))
* **practice:** say what the microphone did, and show a refused one as off ([4c17d9f](https://github.com/moseph333/karaoke-studio/commit/4c17d9f631db0cc1ff4042fea8274e08e5fbac55))
* **processing:** say a song is gone from the server, not that its download failed ([74df6d7](https://github.com/moseph333/karaoke-studio/commit/74df6d719681629a4ad7e6524487bf99b76867b9))
* **shortcuts:** keep arrow keys in the speed group and in an open menu ([16c0054](https://github.com/moseph333/karaoke-studio/commit/16c0054288c95e1e1a07aa1953b0d6f3aff1a7f1))
* **show:** keep a night on while the browser slows a hidden host screen ([f190c7f](https://github.com/moseph333/karaoke-studio/commit/f190c7fdcbd3ecda4119dc0a75bb59485ca01b3f))
* **show:** keep a singer's name readable in a narrow queue row ([c06f846](https://github.com/moseph333/karaoke-studio/commit/c06f846ca49ae7e60d7c603d572484178423130f))
* **show:** say when a song has ended and keep the keyboard on the panel ([f9db0b6](https://github.com/moseph333/karaoke-studio/commit/f9db0b67bf859446507c7110840b1b9d0a5f5378))
* **show:** stop Tab from moving the room's song at the position slider ([158c30c](https://github.com/moseph333/karaoke-studio/commit/158c30cb3112d453579c9d4f41071557d787a736))
* **sign-in:** say how long the wait is after too many wrong tries ([45ceb70](https://github.com/moseph333/karaoke-studio/commit/45ceb70d44dfbab5346464a560828a58d538bcad))
* **stage:** hold a video background still while the song is paused ([2662278](https://github.com/moseph333/karaoke-studio/commit/26622787191ad9270dcd473629b67d6f82c18fd8))
* **stage:** set the page aside while the stage is fullscreen ([428b0d6](https://github.com/moseph333/karaoke-studio/commit/428b0d61eaf33c32cc2c461e54905ba0d37c1782))
* **stems:** count both models of Best in a separation's time left ([a81986e](https://github.com/moseph333/karaoke-studio/commit/a81986e832dbf39d476b29742b19b97259a3ec7b))
* **studio:** print why Split and Improve cannot start, and a job's detail ([37ee7ac](https://github.com/moseph333/karaoke-studio/commit/37ee7ac6bc721ffad1dfee65eff2016c38829762))
* **timeline:** keep a line's edit open while Tab moves to its buttons ([a5c0ca5](https://github.com/moseph333/karaoke-studio/commit/a5c0ca5791351bd1c54c3cd9dcad0a90e152b88d))
* **timeline:** keep the keyboard on the word after splitting a line there ([ee006a5](https://github.com/moseph333/karaoke-studio/commit/ee006a5ae305767f482d5bef57aedb40cf00d021))
* **timeline:** leave the list where it was scrolled while the song is paused ([349e44f](https://github.com/moseph333/karaoke-studio/commit/349e44f3756bd0e43540807a4931e2f947a2e3a7))
* **timeline:** name the Mac's own key on Undo and Redo ([3d80c1d](https://github.com/moseph333/karaoke-studio/commit/3d80c1db670b1c7f012f069778ad2d319740a6cf))
* **timeline:** say a nudge's result and which line is being sung ([476d352](https://github.com/moseph333/karaoke-studio/commit/476d352d42d4ffd04a5625b6fe85492ed3b2ef9b))
* **toasts:** return the keyboard to where it was when a notice is put away ([edff66b](https://github.com/moseph333/karaoke-studio/commit/edff66bbf1908fa7925cd63fd8d60472026e48ce))
* **touch:** make eight short controls a fingertip tall on touch screens ([601ebce](https://github.com/moseph333/karaoke-studio/commit/601ebcedcfa0dec73645e413e321d221e4d1913b))
* **upload:** keep the keyboard on the file picker after removing a file ([2e218c2](https://github.com/moseph333/karaoke-studio/commit/2e218c24f9fe58d4a673994dbe259e13c7e2f2d0))

## [2.30.0](https://github.com/moseph333/karaoke-studio/compare/v2.29.0...v2.30.0) (2026-12-13)


### Features

* add a daily YouTube and lyrics check (backend.tools.canary) ([82b06ff](https://github.com/moseph333/karaoke-studio/commit/82b06ff2c414c36710de71132f69f916797442a5))
* add GET /api/youtube/status for the home screen ([c954d1a](https://github.com/moseph333/karaoke-studio/commit/c954d1aade6f9351f4c61b34c0d189251408c0a3))
* add optional phone alerts through ALERT_WEBHOOK_URL ([2dc9367](https://github.com/moseph333/karaoke-studio/commit/2dc9367d6162aa35ca341d3b32ac98084e384594))
* alert when YouTube stops and starts answering ([afa8d2f](https://github.com/moseph333/karaoke-studio/commit/afa8d2fb3f6531f17e3671cbca44b3e40cdc538a))
* **guide:** start the home screen's tour at run a show ([902161d](https://github.com/moseph333/karaoke-studio/commit/902161de943e58a8df808d44b1f8e78e6b6bb2b1))
* **home:** put run a show in a row of its own under the headline ([5859245](https://github.com/moseph333/karaoke-studio/commit/5859245d053e824deb827ec1bac2da3fca6f342a))
* **lyrics:** guess a song's language from its lyric words ([14e3d2d](https://github.com/moseph333/karaoke-studio/commit/14e3d2dde50ecad80327d3b646de8b33c2b8c3ec))
* offer Fast, an audio file and the demo song on the failed screen ([20f5613](https://github.com/moseph333/karaoke-studio/commit/20f56137d41d0d54097d5a18ca4fa6b97d096c05))
* refresh yt-dlp and run the daily check between updates ([5781e26](https://github.com/moseph333/karaoke-studio/commit/5781e265d2622bbd4fd863d6ea7956fd8a47b046))
* **show:** let guests love the song on stage ([d28eff7](https://github.com/moseph333/karaoke-studio/commit/d28eff738b2bdd88863a93dd8e3251fc95eddf3a))
* **show:** love the song on stage from a guest's phone ([6821ec4](https://github.com/moseph333/karaoke-studio/commit/6821ec4e030fb5f9dd2858fde7cb5d4d3300a8a1))
* **show:** show loved counts under the setlist and in show stats ([fa73946](https://github.com/moseph333/karaoke-studio/commit/fa739462f6c9c1cf31fe1b22d2d8269e48079c73))
* skip a cloud GPU that did not answer for 30 minutes ([562b71a](https://github.com/moseph333/karaoke-studio/commit/562b71a38ee01ef62978d2aee5cf8d7874ec6545))
* start songs a server restart cut off again ([1a91152](https://github.com/moseph333/karaoke-studio/commit/1a91152dccfa689713ec8d837a3040acbf078384))
* warn on the home screen while YouTube downloads fail ([e1b1672](https://github.com/moseph333/karaoke-studio/commit/e1b1672ef968d3f3baeee03cfd341f78f120af72))


### Bug Fixes

* **alignment:** count syllables by the song's language ([e3ab03f](https://github.com/moseph333/karaoke-studio/commit/e3ab03f313c33ed95b55e0b1ee66f6adb04e6126))
* **alignment:** spell numbers in the song's language ([8de98bd](https://github.com/moseph333/karaoke-studio/commit/8de98bd29cbc2ef78799da8946671cbb21f553be))
* **downloader:** read YouTube with yt-dlp's own clients first ([68f78ab](https://github.com/moseph333/karaoke-studio/commit/68f78abaa6a3ff715a86c0ba04f342803d27ea25))
* **lyrics:** drop Spanish and Portuguese credit lines from lyrics ([d76ebe8](https://github.com/moseph333/karaoke-studio/commit/d76ebe81c0068e304c9d714bf7f627b1b785ce19))
* **lyrics:** ignore accents when matching a fuller lyric source ([160645c](https://github.com/moseph333/karaoke-studio/commit/160645cb10f9e823df7631123759cc31a2e77a37))
* **lyrics:** look up fan re-uploads by the song's name, without "REMASTERED" or "(original by …)" ([7b674c8](https://github.com/moseph333/karaoke-studio/commit/7b674c8e52ccfc8605917bd0f44e94783d70bef5))
* **lyrics:** strip Spanish and Portuguese words from song titles ([515c254](https://github.com/moseph333/karaoke-studio/commit/515c25409b301409b819db04a5a8734e19abcaad))

## [2.29.0](https://github.com/moseph333/karaoke-studio/compare/v2.28.0...v2.29.0) (2026-12-12)


### Features

* **checkup:** mark doubted lyrics as right from the song check-up ([e6d3879](https://github.com/moseph333/karaoke-studio/commit/e6d3879a2a9043287f44145c85f8f7e906ef5a34))
* **listening:** let the transcribe worker run with a set number of CPU threads ([eef9e8d](https://github.com/moseph333/karaoke-studio/commit/eef9e8d465d58261931b57e0cc91997093dc33ec))
* **listening:** listen to the vocals on the server's CPU when the cloud did not ([ac4b8b6](https://github.com/moseph333/karaoke-studio/commit/ac4b8b6626c57feed3fc519f25c3c2eb2b91fa0e))
* **lyrics:** flag lyrics of another version of the song by what was heard ([1df3a5a](https://github.com/moseph333/karaoke-studio/commit/1df3a5ad8112cbe995e6e33c1dc66cfcb2883ab5))
* **lyrics:** let a song's lyrics be marked as right ([f2efe39](https://github.com/moseph333/karaoke-studio/commit/f2efe39c769f1472250d9f0f5a9565e51413bf7e))
* **settings:** choose the listening model in Server settings ([0a01c7c](https://github.com/moseph333/karaoke-studio/commit/0a01c7c94d7285cb264d94bfcf6c10745bbd1c97))
* **show:** note on the host screen when a library song's lyrics look wrong ([4760409](https://github.com/moseph333/karaoke-studio/commit/476040997326a9c3617eb9195381878245c9e76b))
* **studio:** say in the check-up when the lyrics look like another version ([24171bc](https://github.com/moseph333/karaoke-studio/commit/24171bc470a9ddf2d324bec4bf8499fe0b51de64))
* **timeline:** mark a flagged line as looking right ([edb2cef](https://github.com/moseph333/karaoke-studio/commit/edb2cef8e4683815a6424566205ddc73c31988e6))


### Bug Fixes

* **api:** mark every field of the analysis responses as required ([65f56ba](https://github.com/moseph333/karaoke-studio/commit/65f56bad91446f3d3cfda5e0720714c458a4606d))
* **links:** refuse song links that would send the server to another address ([c768fbc](https://github.com/moseph333/karaoke-studio/commit/c768fbcf9c82aa3a6e51f8832fda9beb9eb7227c))
* **lyrics:** name a line's three singer parts in the api schema ([67bf01a](https://github.com/moseph333/karaoke-studio/commit/67bf01a236b1f7ffe3754e18441689686338cf49))
* **stage:** type the video shape as the two the renderer takes ([3251da9](https://github.com/moseph333/karaoke-studio/commit/3251da908d6576e36c399d96db18550cc17a395d))

## [2.28.0](https://github.com/moseph333/karaoke-studio/compare/v2.27.0...v2.28.0) (2026-12-12)


### Features

* **cloud:** write down what a new song sings on the GPU that separated it ([59211e9](https://github.com/moseph333/karaoke-studio/commit/59211e9f0c0dc5b640e2119a291ed9a6373978c8))
* **lyrics:** add sung parts the lyrics leave out from what was heard ([c1b558f](https://github.com/moseph333/karaoke-studio/commit/c1b558fbd64d3d5f111c39f117beba71a4a08233))
* **lyrics:** compare a song's lyrics with what was heard sung ([5e35254](https://github.com/moseph333/karaoke-studio/commit/5e35254af3c56330c060407e10cb9ff3db279f84))
* **lyrics:** move a line to where its words were heard ([0493eaa](https://github.com/moseph333/karaoke-studio/commit/0493eaa0869570f6e1d95dfdaf362b12d918d219))
* **lyrics:** review a song's lines in one step after they are timed ([fa44d3e](https://github.com/moseph333/karaoke-studio/commit/fa44d3e0da44c9d4edafddd90c75eb3b098a0cc4))
* **lyrics:** time a new song with the listing that matches what is sung ([5b373f4](https://github.com/moseph333/karaoke-studio/commit/5b373f42875121edb4d53a8880f0b0fb69349114))
* **lyrics:** time a new song's weak lines again before it is ready ([01ee26f](https://github.com/moseph333/karaoke-studio/commit/01ee26f8e22df76d3365b8b0a07ec997d473c7fc))
* **lyrics:** write a song's lyrics as they were heard when no listing is found ([68225c6](https://github.com/moseph333/karaoke-studio/commit/68225c68eafc86720be9473bd2cf7fe66674a2e5))
* **remote:** keep the last Undo under who is on, on the phone too ([712a4b3](https://github.com/moseph333/karaoke-studio/commit/712a4b3159bf891735a1cadef0f3589d79495413))
* **show:** add a tour of the host screen ([bb32f3f](https://github.com/moseph333/karaoke-studio/commit/bb32f3fa999c7f4e1dcde69778d95bb1f745e2db))
* **show:** add help to the host screen ([dba4b90](https://github.com/moseph333/karaoke-studio/commit/dba4b9062b0c925b9586a15f80e6fe9f4731e1cd))
* **show:** offer the host screen's tour to a new host ([aee35c7](https://github.com/moseph333/karaoke-studio/commit/aee35c775ab5fef000a8bc2e7dee0c2fab6f9760))
* **studio:** say in the check-up how a song's lyrics match what is sung ([d8d49c0](https://github.com/moseph333/karaoke-studio/commit/d8d49c0f47c9df1b6bfb631c97b411001d5021fd))
* **tools:** show how a song's lyrics match what was heard in the library review ([36a6c7c](https://github.com/moseph333/karaoke-studio/commit/36a6c7cf9804872532d908dc7d0baf761b2f62f1))
* **tools:** try a new song's review on the songs already in the library ([c66d770](https://github.com/moseph333/karaoke-studio/commit/c66d770da6dfcf817b6705f5da46d326006ed81c))


### Bug Fixes

* **lyrics:** leave a line where it is when nothing was heard at its place ([1e9d9e7](https://github.com/moseph333/karaoke-studio/commit/1e9d9e71958008f1d6c71778b6a6fee7e0534486))
* **show:** list the waiting singers right under the queue's heading ([f6a57d0](https://github.com/moseph333/karaoke-studio/commit/f6a57d002b003f0bb0da12c8ef48873137f8bca1))
* **show:** put the slider that moves the song under the host's picture of it ([c62216f](https://github.com/moseph333/karaoke-studio/commit/c62216f81db515de82d805d489e6f9fcd20135e8))
* **show:** say that a singer joined under Add a singer, not in a notice over the queue ([b9b5137](https://github.com/moseph333/karaoke-studio/commit/b9b51377fb8a56847d01aefb20ecab940ff7c99d))
* **show:** say under the host's duet field that it is left empty for a song sung alone ([6c427a4](https://github.com/moseph333/karaoke-studio/commit/6c427a4270a79244f5d9746b183765f5d3acc42c))
* **show:** show a guest their songs when the page is opened after sign-up closed ([a0b0e4c](https://github.com/moseph333/karaoke-studio/commit/a0b0e4c10d9a27b7a2033841f16985789dd2bba0))
* **stage:** give a line that is pressed to play from it a box a pointer can hit ([2b6348f](https://github.com/moseph333/karaoke-studio/commit/2b6348f3300a87e14f0de57c728c5fe4cded268d))

## [2.27.0](https://github.com/moseph333/karaoke-studio/compare/v2.26.0...v2.27.0) (2026-12-11)


### Features

* **show:** keep the host's place on the host screen and steer more of the night from the phone ([34eb760](https://github.com/moseph333/karaoke-studio/commit/34eb760a226bd55f2b6928bf7e483e90c13c4747))
* **timeline:** make the line list one stop for Tab, moved through with the arrow keys ([3d4c343](https://github.com/moseph333/karaoke-studio/commit/3d4c343ef80d125b425ba79d04741d55942b70ea))
* **timeline:** reach an opened line's word buttons with the arrow keys ([af55f89](https://github.com/moseph333/karaoke-studio/commit/af55f8980f24b6e086d742603f52eec7fa41b5a5))
* **timeline:** save lyric edits with Ctrl/Cmd+S ([c6c40c9](https://github.com/moseph333/karaoke-studio/commit/c6c40c9d971250ae8d7ecf6f80a2b23b191a744b))


### Bug Fixes

* **admin:** ask before server settings are closed with changes not saved ([ea52a40](https://github.com/moseph333/karaoke-studio/commit/ea52a40fc18ddad7218868415596861141ec2e95))
* **guide:** let a phone zoom in while a tour is up ([cabbaf1](https://github.com/moseph333/karaoke-studio/commit/cabbaf109cdff37d48fe65e6a9e7b4388e766789))
* **home:** keep the keyboard in the library's search after its filters are cleared ([f93d8a3](https://github.com/moseph333/karaoke-studio/commit/f93d8a3943338663452c937d0d5e8c61f070d076))
* **home:** make the library's songs a list ([a365fe9](https://github.com/moseph333/karaoke-studio/commit/a365fe997db405bcfd398dae82e7634365b61836))
* **home:** say how many songs a library search or filter left ([53f6a88](https://github.com/moseph333/karaoke-studio/commit/53f6a885f7f9a3d1447d356be0d9352bb4274028))
* **home:** say what went wrong with a link or an upload next to the field ([723821c](https://github.com/moseph333/karaoke-studio/commit/723821c04a274c78413de0c0aa192b7862bd640e))
* **home:** show focus on the home screen's fields with the app's focus ring ([7a6cd1f](https://github.com/moseph333/karaoke-studio/commit/7a6cd1f21ec6cc14c849508719595742a1d8470a))
* **look:** name the sung and unsung colours by the words beside their swatches ([54003a7](https://github.com/moseph333/karaoke-studio/commit/54003a74de0055dd0f02d39bb444decab742173d))
* **show:** bring the sign-up confirm onto the guest's screen when a song is picked ([ee7fcee](https://github.com/moseph333/karaoke-studio/commit/ee7fcee18245f1ccd7e7f441bc7e73a35bbafa38))
* **show:** keep stray keys, clicks and one-press wipes from breaking a night ([327904b](https://github.com/moseph333/karaoke-studio/commit/327904b8882ed4fccc49d45af46e1084548f39e0))
* **show:** keep the song a guest picked before typing their name ([8010567](https://github.com/moseph333/karaoke-studio/commit/801056738b26c098470b28328a5d1b30651e16a6))
* **show:** print the address to type on a slip with the place on one line and the code large ([3b5e1ad](https://github.com/moseph333/karaoke-studio/commit/3b5e1ad2f9d7a3e565148ce7e3ea3bd2d33224c1))
* **show:** say aloud what a guest's press did and keep the keyboard where the page went on ([1197b4c](https://github.com/moseph333/karaoke-studio/commit/1197b4cdf93cffb2b6bf981c7678653962322b68))
* **show:** show the address to type on the TV with the place on one line and the code large ([f213979](https://github.com/moseph333/karaoke-studio/commit/f2139798edf9d3ebcc69412f7e1406424ea580d7))
* **show:** sign a guest up once when a lost answer makes them press again ([811bee2](https://github.com/moseph333/karaoke-studio/commit/811bee26f0ee7bfdcdd11bf96cbfc1893d5600f3))
* **show:** size the TV's cards by the screen so a long name stays on it and clear of the code ([7388ed0](https://github.com/moseph333/karaoke-studio/commit/7388ed0221eb06907ffa265ef14d9392d437b7e5))
* **show:** tell a guest the sign-up page is opening, and say plainly when it did not ([65c0503](https://github.com/moseph333/karaoke-studio/commit/65c05037ea19e62bec5c19dde75ff7eecf9a24da))
* **show:** tell a guest their own song is on instead of asking them to cheer for themselves ([aa6df0f](https://github.com/moseph333/karaoke-studio/commit/aa6df0fd849370c5c9627717fa32555a380634c8))
* **show:** word the guest's sign-up page for somebody who has never seen the studio ([8f56019](https://github.com/moseph333/karaoke-studio/commit/8f560196be709fbe1c42bf9fd7ef6d760e395e31))
* **stage:** bring a put-away pointer back in a browser that reports no screen position ([b6a7ecc](https://github.com/moseph333/karaoke-studio/commit/b6a7ecc1ad8e9c9ac19e3dc2ee669531eb2f15e9))
* **stage:** put the pointer away over the TV's cards and videos once it is still ([358af50](https://github.com/moseph333/karaoke-studio/commit/358af50b63a211558810972e277d04f78ebe3875))
* **stage:** say on a stage window that nothing reaches where it has to be opened ([0ac0d20](https://github.com/moseph333/karaoke-studio/commit/0ac0d202dd2d3857eb47dcd466bf1c296479111d))
* **studio:** name the header's way back to the library "Library", not "New Song" ([d3712ca](https://github.com/moseph333/karaoke-studio/commit/d3712caa40c6d4d067ab286e10173050d2694d95))
* **studio:** say in plain words why this server cannot split vocals or run a model ([93604a1](https://github.com/moseph333/karaoke-studio/commit/93604a189681ad0762435c50d14460b6b952bfcb))
* **timeline:** say in words on the row why a line needs review ([ff66e21](https://github.com/moseph333/karaoke-studio/commit/ff66e21c51a30eb4f93292c8a9f1bbf85fe05226))
* **timeline:** tell a repeated word's controls apart and make the word a button ([f54b799](https://github.com/moseph333/karaoke-studio/commit/f54b7995df958090a0b32e73db3de7a970aa4310))

## [2.26.0](https://github.com/moseph333/karaoke-studio/compare/v2.25.0...v2.26.0) (2026-12-09)


### Features

* **show:** a first-timers night, with the host's word on who is new ([6beb8a2](https://github.com/moseph333/karaoke-studio/commit/6beb8a20831526f8c3c554b8707a9a49ad062bf2))
* **show:** eleven themes with pieces of their own ([8822e8c](https://github.com/moseph333/karaoke-studio/commit/8822e8c384a0f12f4cf6819e0ab0b73fdb0c52aa))
* **show:** hold the place of a singer who is not there ([2bef2e3](https://github.com/moseph333/karaoke-studio/commit/2bef2e386198ce74bea9119ca45b06470ae6fdba))
* **show:** let the host say what the roulette's wheel holds ([f3a25c5](https://github.com/moseph333/karaoke-studio/commit/f3a25c537799f48a8fcc74e2694855eb80490ab4))
* **show:** set the songs one phone may have waiting, and call last call ([74424d6](https://github.com/moseph333/karaoke-studio/commit/74424d665c77b1583edd9bf0bb79d7758972b56a))
* **show:** seven more themes for a night, from the pieces there are ([99158c3](https://github.com/moseph333/karaoke-studio/commit/99158c39fd7f8b29be702d96ef854d2ccee95082))
* **show:** sign up a duet or a group as one song ([374ae5d](https://github.com/moseph333/karaoke-studio/commit/374ae5d1f6a380e27a48157aabadb9e766c82100))
* **show:** start the roulette's wheel on karaoke videos alone ([ef80fd0](https://github.com/moseph333/karaoke-studio/commit/ef80fd05e0f6536ad944935fe69d66cf7f0ef411))


### Bug Fixes

* **auth:** let a good token and the right sign-up code through a limited address ([dc3181d](https://github.com/moseph333/karaoke-studio/commit/dc3181d8cd900aea7718b2616e9233dbe8e94444))
* **server:** keep yt-dlp new and tell the owner when YouTube stops answering ([243fede](https://github.com/moseph333/karaoke-studio/commit/243fede2893fa5c416b4920d0df36c2f46d83186))
* **show:** hold an update back while a room is signing up or on a break ([a562d4d](https://github.com/moseph333/karaoke-studio/commit/a562d4d725d94d19d1e404d36446e81e43f7be62))
* **show:** keep a backup and daily copies of a venue's show files ([06ca607](https://github.com/moseph333/karaoke-studio/commit/06ca60796ab13f1a06692e030e9223b3341e9d0c))
* **show:** keep one phone from flooding the search and the sign-ups ([2d4ddbc](https://github.com/moseph333/karaoke-studio/commit/2d4ddbc9bf9bab631c28074c4f552f3afc717c03))
* **show:** tell a night's screens when the server has a newer version ([c1bd347](https://github.com/moseph333/karaoke-studio/commit/c1bd3474018c1e47534363fd84f43e037e5d2d8b))

## [2.25.0](https://github.com/moseph333/karaoke-studio/compare/v2.24.0...v2.25.0) (2026-12-06)


### Features

* **show:** call a singer up to a walk-up song the host picks ([7611193](https://github.com/moseph333/karaoke-studio/commit/7611193d67b939dbf8a26f379422846131629f29))
* **show:** cheers and applause, house music, and a guest's place in the line ([d266bf2](https://github.com/moseph333/karaoke-studio/commit/d266bf2ca90e4212f7759c8807001b444cdb0925))
* **show:** fill the house music from a spotify playlist ([3f98fc4](https://github.com/moseph333/karaoke-studio/commit/3f98fc4257f1a1244d6610805207dd56bbb39281))
* **show:** let a singer change their song or go later from the phone, and say how long the wait is ([02582e9](https://github.com/moseph333/karaoke-studio/commit/02582e981a06d2d81a19f8d5dfd25e709872261f))
* **show:** let the room join in with cheers from phones and an applause meter ([058f818](https://github.com/moseph333/karaoke-studio/commit/058f818efba627fc766bbaee46e232e311342893))
* **show:** play house music while nobody is singing ([2d3a4a0](https://github.com/moseph333/karaoke-studio/commit/2d3a4a0c152b25b323a021dc65a218e5387c3f19))
* **show:** run a show from the host's phone ([35b871b](https://github.com/moseph333/karaoke-studio/commit/35b871b725827752fcf556c734452cd38ffce820))

## [2.24.0](https://github.com/moseph333/karaoke-studio/compare/v2.23.0...v2.24.0) (2026-12-04)


### Features

* **achievements:** things to try for somebody new, and counts for regulars ([33a588d](https://github.com/moseph333/karaoke-studio/commit/33a588d3777704c429acec5e5f696666c40b8b6e))
* **search:** offer songs to start with under an empty search box ([e271dec](https://github.com/moseph333/karaoke-studio/commit/e271dec38c2012cce58fdbe1237755b68a30b09b))
* **show:** add karaoke roulette, where the wheel picks a singer's song ([b14d186](https://github.com/moseph333/karaoke-studio/commit/b14d1867df62a63756b93e55d5acc0deb1a59df9))
* **show:** count singers in, put shout-outs on the tv and roll the night's credits ([0709d44](https://github.com/moseph333/karaoke-studio/commit/0709d44343dfd3d0b99acd26540d37c6d1e71980))
* **show:** dress a karaoke night in a holiday theme ([db92205](https://github.com/moseph333/karaoke-studio/commit/db92205605bbd5868e651387e673133fa2805cac))
* **show:** give each singer a setlist of the night to share or download ([9e4d6bd](https://github.com/moseph333/karaoke-studio/commit/9e4d6bd0a7bcf73a965a996237dc08860a416ebc))
* **show:** keep what was sung night by night, and offer a regular their songs again ([84d438d](https://github.com/moseph333/karaoke-studio/commit/84d438dca08e014a2ab2f2a69b33fe875101695d))
* **show:** offer a guest the songs their phone sang here before, and the room's most sung ([877b1dc](https://github.com/moseph333/karaoke-studio/commit/877b1dc069791d3129223aaf5dd3f32fb8ffc750))
* **stats:** add stats pages for a venue's shows and for the server's owner ([22cd5be](https://github.com/moseph333/karaoke-studio/commit/22cd5be102a8e195b636002e0643687d86b38b42))


### Bug Fixes

* **show:** name the again button of a sung singer by the word it shows ([7f7f67c](https://github.com/moseph333/karaoke-studio/commit/7f7f67cb6be0bddb3623ada3f79e7b657ffc3ee5))
* **show:** name the sung list's again button by the word it shows ([ba4489d](https://github.com/moseph333/karaoke-studio/commit/ba4489d2ea64dc0050343b71476c6ec93c34b28e))
* **toasts:** give a toast's dismiss button a fingertip's width ([7929fe0](https://github.com/moseph333/karaoke-studio/commit/7929fe0df65902eaec8b94596af213eb95b53243))

## [2.23.0](https://github.com/moseph333/karaoke-studio/compare/v2.22.0...v2.23.0) (2026-12-02)


### Features

* **show:** know before a karaoke video is picked whether it will play, and read its description for the version ([354a066](https://github.com/moseph333/karaoke-studio/commit/354a06636560b392648de50c669ae8c00457be2a))
* **show:** know whose recording of a song each karaoke video follows ([1d9ce6b](https://github.com/moseph333/karaoke-studio/commit/1d9ce6b129404dd5bc50ea31e54ce6fc480809f1))
* **show:** let a venue keep a do-not-play list of artists and songs ([94d1bb1](https://github.com/moseph333/karaoke-studio/commit/94d1bb18e5fdcb654e336fb394fbfe466efbaa78))
* **show:** like or dislike a karaoke video from the search and from Now singing ([c3e0647](https://github.com/moseph333/karaoke-studio/commit/c3e064763cd8489064099dc27146fd7b2f59c9f8))
* **show:** list a song's karaoke videos under the artist whose record each follows ([5fc204c](https://github.com/moseph333/karaoke-studio/commit/5fc204c0e383e9788eaf0f8b9ef8224b9b382e11))
* **show:** remember the videos a venue has used, and a host's like or dislike of each ([f4cb293](https://github.com/moseph333/karaoke-studio/commit/f4cb29362092406775f3a8da3b8630eab2387f96))
* **show:** remember what worked here, and say whether a karaoke video will play and whose recording it follows ([18c940e](https://github.com/moseph333/karaoke-studio/commit/18c940e306a020128e72f1aa8fac4b96c12f0b06))
* **show:** say on a video's row that it needs a copy first or cannot play here ([0c8be9c](https://github.com/moseph333/karaoke-studio/commit/0c8be9c43ab5795f015da8de6be8370739556000))
* **show:** tell a song's karaoke videos apart by key, arrangement, duet part and channel ([118bfc6](https://github.com/moseph333/karaoke-studio/commit/118bfc6daf7f6ccc8bd55b85726f2d513a7156db))
* **show:** watch a karaoke video in the search before it is picked ([277e19c](https://github.com/moseph333/karaoke-studio/commit/277e19c34d1891bf09c1c3b8ce583f42da7ecaf5))


### Bug Fixes

* **show:** give the song and artist choice of the do-not-play list a fingertip's width ([53562f1](https://github.com/moseph333/karaoke-studio/commit/53562f1efa4061d287559c0bbd61f63f8d0c0eb9))

## [2.22.0](https://github.com/moseph333/karaoke-studio/compare/v2.21.0...v2.22.0) (2026-12-01)


### Features

* **show:** guests take a sign-up back and ask for a song from their phones ([91f028d](https://github.com/moseph333/karaoke-studio/commit/91f028d208f6071913346891df008770627985df))


### Bug Fixes

* **render:** stop a render on this server that hangs, and let a cancel reach it ([3e29305](https://github.com/moseph333/karaoke-studio/commit/3e293054073b850303c153fca335f621dc6ea77d))
* **server:** keep answering while a show's night is saved, and read the library file only when it changed ([715492a](https://github.com/moseph333/karaoke-studio/commit/715492ac9b4762c52417e660a5e1a3c0105db005))
* **studio:** let the microphone go when it cannot be listened to, keep the studio up when a dialog fails, and ask the palette's songs as summaries ([c95ea2d](https://github.com/moseph333/karaoke-studio/commit/c95ea2d5f54fe1aef652ec0bf5428b8e105cb767))
* **update:** go back when compose cannot start the update, and never restart under a show that began during the wait ([0db89bf](https://github.com/moseph333/karaoke-studio/commit/0db89bf1e3c1082d215846919b599a327e313083))

## [2.21.0](https://github.com/moseph333/karaoke-studio/compare/v2.20.0...v2.21.0) (2026-11-30)


### Features

* **auth:** sign out of the studio from the profile dialog ([2dfa066](https://github.com/moseph333/karaoke-studio/commit/2dfa066458029ccd34aa55b721cc2054b00c7ed3))
* **intake:** a demo song that is ready at once ([a24f4a0](https://github.com/moseph333/karaoke-studio/commit/a24f4a0c8bce8d082b24ba03fed1d7f5d2b6ff15))
* **intake:** say when a song is ready, wherever the studio is by then ([561b531](https://github.com/moseph333/karaoke-studio/commit/561b5314bf74612e8cd4d468f2e2002d04e512bf))
* **library:** keep songs as favourites ([7710863](https://github.com/moseph333/karaoke-studio/commit/771086364b7bc6ac9d1830e27a574c22bb2ba7d6))
* **show:** keep the night on the server, and take sign-ups from phones ([e8dd776](https://github.com/moseph333/karaoke-studio/commit/e8dd7762b466d802c8ce8bbb544a8c817eb44416))
* **show:** rooms, so a second show leaves the venue's alone ([4871117](https://github.com/moseph333/karaoke-studio/commit/48711176385328e780ccc49ccf2ee04c3fe446e9))
* **show:** sign up for a song from a phone, and slips that carry the code ([d48422b](https://github.com/moseph333/karaoke-studio/commit/d48422b87837cb7bbb97529579aa138fa5b55e8e))
* **show:** the host screen saves the night to the server and takes sign-ups ([65c0e68](https://github.com/moseph333/karaoke-studio/commit/65c0e68e824c32d7dfc5331d5515c509be37fe0b))
* **update:** leave an update for later while a karaoke night is on ([206b6c6](https://github.com/moseph333/karaoke-studio/commit/206b6c62bb52dfa755876564e92bb2101a12cf62))


### Bug Fixes

* **stage:** keep a backdrop that a request beside this one is sending ([ddd4577](https://github.com/moseph333/karaoke-studio/commit/ddd45775446affb942bf9683e22ccf6544b6fc83))

## [2.20.0](https://github.com/moseph333/karaoke-studio/compare/v2.19.0...v2.20.0) (2026-11-29)


### Features

* **app:** say when the server cannot be reached ([9ddf1fb](https://github.com/moseph333/karaoke-studio/commit/9ddf1fbc485cb7a729751b6e2d1913af2f151c68))
* **media:** send cover art and the stage backdrop as small images ([7e96782](https://github.com/moseph333/karaoke-studio/commit/7e96782ec8210a51553a29d7b11b552f03f3aeba))


### Bug Fixes

* **a11y:** name controls by the words they show ([130fe56](https://github.com/moseph333/karaoke-studio/commit/130fe568ebbd95b49aab1aee5240e7e9b343a55e))
* **app:** keep the connection notice up when an earlier request answers late ([bbb5897](https://github.com/moseph333/karaoke-studio/commit/bbb5897b86d513ee50821ccd8858391b13790dae))
* **header:** name the Search button by the word it shows ([989595d](https://github.com/moseph333/karaoke-studio/commit/989595d5fb141aeb2449103ca18e69b2469991cd))
* **media:** fetch one cover per song in Safari, not two ([c63c007](https://github.com/moseph333/karaoke-studio/commit/c63c0070c78700df2ab6fbabfe0dc412ee25d948))
* **server:** compress the page's own HTML ([575dca7](https://github.com/moseph333/karaoke-studio/commit/575dca70b1bc23d9eb06d20c1e7636d4c5e03704))
* **show:** let a reloaded host screen load in WebKit ([4e886b0](https://github.com/moseph333/karaoke-studio/commit/4e886b0c2eb1757fda818c54c81aa08378434a44))
* **show:** never show a loaded song beside "could not be loaded" ([03404fb](https://github.com/moseph333/karaoke-studio/commit/03404fb73c4b4f6c6bae84893e0ec4e0e34d8ae0))
* **studio:** show the stage first on a phone at a first visit ([4261f02](https://github.com/moseph333/karaoke-studio/commit/4261f02d6bd0b82bcd91c2520b1b260d9e888b42))
* **touch:** give every switch a finger-sized tap area ([b22863d](https://github.com/moseph333/karaoke-studio/commit/b22863d270cab7330beaea9a3ed12f97787dac01))

## [2.19.0](https://github.com/moseph333/karaoke-studio/compare/v2.18.0...v2.19.0) (2026-11-29)


### Features

* **stage:** fit the fullscreen stage to a phone ([8338978](https://github.com/moseph333/karaoke-studio/commit/8338978e4130a4d3cee8ef2bcecce40082d14462))


### Bug Fixes

* **layout:** keep the header and the phone tabs in view while the page scrolls ([3016ffe](https://github.com/moseph333/karaoke-studio/commit/3016ffeb91f1d66c2b8b2e750a029bb2cd4d9adc))
* **practice:** show the practice panel when it opens on a phone ([fc9c0ad](https://github.com/moseph333/karaoke-studio/commit/fc9c0ad47b9f8de0f248fb6e3ca3afd367f3108d))
* **touch:** keep controls and fields finger-sized on tablets and sideways phones ([5d86884](https://github.com/moseph333/karaoke-studio/commit/5d86884e69c5c971fc8e764756f110adcd25276a))

## [2.18.0](https://github.com/moseph333/karaoke-studio/compare/v2.17.0...v2.18.0) (2026-11-29)


### Features

* **auth:** renew a show sign-in while the host screen is in use ([c46d90f](https://github.com/moseph333/karaoke-studio/commit/c46d90f90774d89b8dddfaae4bb85a520b1d42b2))
* **auth:** say how long a sign-in has left ([43ed83e](https://github.com/moseph333/karaoke-studio/commit/43ed83ec8f61cb4662ba6c7a29e24c092c745a4e))
* **server:** send a content security policy with the studio's pages ([0b19a81](https://github.com/moseph333/karaoke-studio/commit/0b19a81f50762de79620c62672366f36ec99e129))
* **show:** ask for a fresh studio sign-in before the night starts ([6ffaec6](https://github.com/moseph333/karaoke-studio/commit/6ffaec61a7f64630c9659f64f775f29f07954265))
* **show:** hold the night's name on the stage while the host screen reloads ([8e0ba97](https://github.com/moseph333/karaoke-studio/commit/8e0ba977e1c276128bca6670f93efdc78240c4dd))
* **show:** offer to resume a song that was cut off ([5843ed0](https://github.com/moseph333/karaoke-studio/commit/5843ed0466af373d1e2ea57064fa35910e72edf8))
* **show:** start a new night ([71546bf](https://github.com/moseph333/karaoke-studio/commit/71546bf9589493a53268fce7bb22647d2f45c1c7))
* **show:** undo a skip, an ended song or a singer taken off ([588c538](https://github.com/moseph333/karaoke-studio/commit/588c538c07a674959fe590ac4f5a18f7baca1af7))
* **store:** keep a copy of the library for each of the last 14 days ([7a09094](https://github.com/moseph333/karaoke-studio/commit/7a09094e040ce3305634dc975f0c1865eeb7f1e6))
* **update:** go back to the old version when the new one does not come up ([ecd1ad0](https://github.com/moseph333/karaoke-studio/commit/ecd1ad0f3f2afe755f7cb4bcdaad8c8d3515a535))


### Bug Fixes

* **docker:** build the image's frontend from the locked dependencies ([312744f](https://github.com/moseph333/karaoke-studio/commit/312744fdc20c65111f8044d78a39ccba1c6f961a))
* **show:** keep a studio tab's lyrics off the stage during a show ([dd03d9c](https://github.com/moseph333/karaoke-studio/commit/dd03d9c4c067d4a299ff414886570ec81bfc0854))
* **show:** keep focus on a moved singer and say the new place ([2db296a](https://github.com/moseph333/karaoke-studio/commit/2db296affcb33102b240c34594f88950306df447))
* **show:** keep the show on screen when the sign-in ends ([9d961ba](https://github.com/moseph333/karaoke-studio/commit/9d961baade570dcae413100b3bf077a1015d1f15))
* **show:** list songs made during the night ([f93d3e1](https://github.com/moseph333/karaoke-studio/commit/f93d3e1510217bf5ac197447954dd5c97c6ef4bd))
* **show:** load the song when Start is pressed as the host screen appears ([fefb046](https://github.com/moseph333/karaoke-studio/commit/fefb046604ffca30c414021f5de4319e138aeb9d))
* **show:** notice a stage window that has gone ([e09e88d](https://github.com/moseph333/karaoke-studio/commit/e09e88df7b1b8df00e9c2f05388085b129296bc4))
* **show:** run the show from one tab at a time ([780c83a](https://github.com/moseph333/karaoke-studio/commit/780c83a39d74052c5939c9488c05666f5e8799ef))
* **show:** start a video where it was when the stage window comes back ([1b54451](https://github.com/moseph333/karaoke-studio/commit/1b54451bd89c5290f48601c6a4a96ba10bec87a9))

## [2.17.0](https://github.com/moseph333/karaoke-studio/compare/v2.16.0...v2.17.0) (2026-11-27)


### Features

* **practice:** add a practice view that repeats a part of the song ([9375e23](https://github.com/moseph333/karaoke-studio/commit/9375e23315b1441dac10b84507a80b9db72aea46))
* **practice:** score each pass ([7c73108](https://github.com/moseph333/karaoke-studio/commit/7c731089ae3ba74d3716b60257d45d7c99b276ac))
* **practice:** serve the vocals alone at the song's key ([784314e](https://github.com/moseph333/karaoke-studio/commit/784314e9609e14c6669527f43601566984222ab0))
* **practice:** show the singer's pitch against the melody ([f7a0c18](https://github.com/moseph333/karaoke-studio/commit/f7a0c182543410dca877c1e06c7a9c6053ed0aca))
* **practice:** switch the original singer on and off at once ([055c0bd](https://github.com/moseph333/karaoke-studio/commit/055c0bd8fe172258ce91e469b69a9d127c41f115))
* **practice:** work out the melody and allow the microphone ([3c3a8c9](https://github.com/moseph333/karaoke-studio/commit/3c3a8c94dd6692dcd38ce0151542395285db80da))

## [2.16.0](https://github.com/moseph333/karaoke-studio/compare/v2.15.0...v2.16.0) (2026-11-27)


### Features

* **show:** have singers take turns in the queue ([a03857c](https://github.com/moseph333/karaoke-studio/commit/a03857c949f6d20d69003293a46abd893d5b9619))

## [2.15.0](https://github.com/moseph333/karaoke-studio/compare/v2.14.0...v2.15.0) (2026-11-27)


### Features

* **admin:** add the server settings page ([0f79695](https://github.com/moseph333/karaoke-studio/commit/0f796956c4939d569912591e9e72e308fe407ac5))
* **admin:** unlock server settings with an admin passphrase ([5282f5a](https://github.com/moseph333/karaoke-studio/commit/5282f5af813956b6154a6922598effc00af73e52))
* **server:** let saved settings override the environment ([3e89484](https://github.com/moseph333/karaoke-studio/commit/3e8948450b5670eff5a39ab498cd268320c44d6d))
* **show:** ask for a song the show could not find ([57e2bc2](https://github.com/moseph333/karaoke-studio/commit/57e2bc2a711216745e873575d1796c3b4fd22267))
* **show:** drag a singer to another place in the queue ([0d73b55](https://github.com/moseph333/karaoke-studio/commit/0d73b555acd1e6fa8b736469033d08b4f324a3a7))
* **show:** give a venue a passphrase that only runs the show ([ab772f2](https://github.com/moseph333/karaoke-studio/commit/ab772f24ddc6443225a0ad7777ac8ae2e592ea41))
* **show:** run a karaoke night from a queue ([0fa18cf](https://github.com/moseph333/karaoke-studio/commit/0fa18cf6457cfc350afb2312ed12b3054da8791a))
* **show:** show the stage's video on the host screen without sound ([e934d0b](https://github.com/moseph333/karaoke-studio/commit/e934d0ba5e65aedd85d8ec166a27c5d02596842d))
* **stage:** show the stage in a second window ([1ca030b](https://github.com/moseph333/karaoke-studio/commit/1ca030bb56170c9b4bb03aac829bcca1d73cbb35))
* **stems:** choose which quality presets a server offers ([096e231](https://github.com/moseph333/karaoke-studio/commit/096e231b776875d820233340325ed31fe3b1c6c1))


### Bug Fixes

* **intake:** start a failed song again with the lyrics pasted for it ([54ddb38](https://github.com/moseph333/karaoke-studio/commit/54ddb3861dc8b0b00dd63f9cb12f1bbdd27bfbc7))
* **intake:** stop text fields at the lengths the server accepts ([13c1652](https://github.com/moseph333/karaoke-studio/commit/13c16525ba7491fc2b0a761c6af982bcc1389ed0))
* **show:** clear the song search once a singer is queued ([13985ff](https://github.com/moseph333/karaoke-studio/commit/13985ff52e89ddb63d721266d99bd50573c3f17d))
* **stage:** delete an uploaded background the studio has replaced or removed ([fac45b7](https://github.com/moseph333/karaoke-studio/commit/fac45b76c3326d03e507d2a5145e5437f957b6d4))

## [2.14.0](https://github.com/moseph333/karaoke-studio/compare/v2.13.0...v2.14.0) (2026-11-25)


### Features

* **cloud:** make a looping background video from a song's lyrics on the gpu ([65ff0d0](https://github.com/moseph333/karaoke-studio/commit/65ff0d0c5ebd632c5ecec598e3ada5239d07ddb0))
* **export:** draw exported videos in the five new looks ([bc457b8](https://github.com/moseph333/karaoke-studio/commit/bc457b8c2a283b0a235fa6066a05d5e1f4baa845))
* **export:** say that the .ass download is laid out for the look's typeface ([c1f6fce](https://github.com/moseph333/karaoke-studio/commit/c1f6fce6e3b5946c87ab3d4956988739d3c5d3c8))
* **guide:** show a tour of the studio from the first-song card ([4a12266](https://github.com/moseph333/karaoke-studio/commit/4a12266c8b3561550ffb473b9351bb0ca0961481))
* **help:** list what you can do and point at each control ([da6b850](https://github.com/moseph333/karaoke-studio/commit/da6b8500aa9b0a1137920e6ad73a9e0556883d8e))
* **home:** show a short tour of the home screen ([ed89edd](https://github.com/moseph333/karaoke-studio/commit/ed89edd0a37bd2dadf38d45145d80afb17936359))
* **look:** choose best or fast when making a song loop ([c012402](https://github.com/moseph333/karaoke-studio/commit/c012402f5000d8a3b5a681c95f8991850fa134ef))
* **look:** make a song loop from the look panel and show it on the stage ([a3782aa](https://github.com/moseph333/karaoke-studio/commit/a3782aac4e4b943efd278d28ef68c95f7ecb574d))
* **loops:** make a song's loop as a background job on the cloud gpu ([4460564](https://github.com/moseph333/karaoke-studio/commit/44605642c36892e9414615a8b9085f64050d4911))
* **palette:** start the tour or find a feature by typing ([6d3c1e5](https://github.com/moseph333/karaoke-studio/commit/6d3c1e54e87f15013ae7f2f56d6d1ddd3a41d556))
* **render:** draw the song's loop behind the lyrics of an export ([4ac8eca](https://github.com/moseph333/karaoke-studio/commit/4ac8eca0397f3b0d080a6fed0d666476a75ddd4b))
* **stage:** serve the cover art the way a look treats it ([5ff8242](https://github.com/moseph333/karaoke-studio/commit/5ff8242e513a26709bfca16c1ed00b0ac990bbae))
* **stage:** show the video's frame on the stage, in five looks ([25e9491](https://github.com/moseph333/karaoke-studio/commit/25e949101707486e88b2faf6b5a60dc06f7c580d))


### Bug Fixes

* **cloud:** ask for a fixed camera, so a song loop repeats without a double image ([e074061](https://github.com/moseph333/karaoke-studio/commit/e074061fba8421e1883c85809433c0171f879d78))
* **cloud:** get a song loop through its last two steps on the cloud gpu ([4f2d409](https://github.com/moseph333/karaoke-studio/commit/4f2d40954c00e00c9a5755941777cb3361b2dbe5))
* **cloud:** keep the model libraries' progress bars out of a song loop's progress ([5605118](https://github.com/moseph333/karaoke-studio/commit/5605118ef69d8d8a39561eee5ed60de74ee2434a))
* **cloud:** make song loops only on gpus they are known to fit ([396094c](https://github.com/moseph333/karaoke-studio/commit/396094cd0428604fc102263f1f19c42c95b3aab2))
* **cloud:** take a song title that begins with a dash as the title ([506f39c](https://github.com/moseph333/karaoke-studio/commit/506f39c55052940f298a95a4dd101d33c2e73113))
* **export:** give a very long line more rows instead of running it off the frame ([44c1901](https://github.com/moseph333/karaoke-studio/commit/44c19010e3afa6303dee4ba5d0ac517615f5c83a))
* **export:** keep the end card up to the video's last frame ([7761a99](https://github.com/moseph333/karaoke-studio/commit/7761a99b9aa0646811ea0033601cad909d643c4a))
* **export:** show what starts with the song from the video's first frame ([24bf222](https://github.com/moseph333/karaoke-studio/commit/24bf22263525572d049ddc86c670cb295cbaabc0))
* **look:** show each look's sample as a strip of the frame that can be read ([a212706](https://github.com/moseph333/karaoke-studio/commit/a2127064405a4a35a45b2c9fce806cd79506c67b))
* **pwa:** leave font files out of the service worker's asset cache ([becab7c](https://github.com/moseph333/karaoke-studio/commit/becab7cf77622597b27c1f0bab99b73238130db9))
* **render:** draw a look's lyrics on frames in the video's own colour format ([12b6fef](https://github.com/moseph333/karaoke-studio/commit/12b6fef4bd643696941d3adb24c751f105d393e8))
* **render:** draw the visualizer's bars in the look's colour ([d303364](https://github.com/moseph333/karaoke-studio/commit/d303364698399b610991e4caddc650c21d76a984))
* **stage:** count the toolbar in the stage's height and fit a 9:16 frame on a phone ([b4131cb](https://github.com/moseph333/karaoke-studio/commit/b4131cb6b066b9da3ab25c971a839657ab849dd5))
* **stage:** keep the visualizer under the lyrics, in the band the video draws it in ([4971ca6](https://github.com/moseph333/karaoke-studio/commit/4971ca67d5f7206ca6005fa5a408ecf3d92fd83a))
* **stage:** light as much of a word as the video does ([8737df6](https://github.com/moseph333/karaoke-studio/commit/8737df636970a4c5e659a7e29479b4fe5396fb2b))

## [2.13.0](https://github.com/moseph333/karaoke-studio/compare/v2.12.0...v2.13.0) (2026-11-22)


### Features

* **album:** list an album's songs as numbered rows with one yellow action ([9ccd4f3](https://github.com/moseph333/karaoke-studio/commit/9ccd4f38fffd849c526f6fa286c7239d9a2b11db))
* **auth:** open the sign-in dialog on a marquee title instead of a lock tile ([af0e95b](https://github.com/moseph333/karaoke-studio/commit/af0e95b6cb4a8ef8f9b45baa8d39540a1bfd461a))
* **copy:** name controls for what they do, in plain words ([820318f](https://github.com/moseph333/karaoke-studio/commit/820318f4b429ac1ba5195c3b218d70a5fa98c27d))
* **dialogs:** give dialogs a bare title, text tabs and plain rows ([88438d6](https://github.com/moseph333/karaoke-studio/commit/88438d6345d3a4e39937fb179c4e9468cbcb2414))
* **dialogs:** take the remaining filled boxes out of the small dialogs and menus ([371311f](https://github.com/moseph333/karaoke-studio/commit/371311fca46dc5266b444c282ef83894c2c5348d))
* **export:** lay the export dialog out as sections under rules, in plain words ([cba858a](https://github.com/moseph333/karaoke-studio/commit/cba858a30a47674797eb1a753f367e7ed06ad9cd))
* **fonts:** set the interface in sofia sans ([0284ec3](https://github.com/moseph333/karaoke-studio/commit/0284ec31b30afd8acfd22d7dfe8bf82d672a16d3))
* **help:** say how to keep backing vocals or a duet partner in ([7f2fd3b](https://github.com/moseph333/karaoke-studio/commit/7f2fd3b6dc3b0adb6ca73f80aff1dd1e66dd123e))
* **home:** rebuild the home screen, song list and top bar as a marquee ([2be5a66](https://github.com/moseph333/karaoke-studio/commit/2be5a6623c06f67ce2aea1ba564a25f334176af8))
* **mix:** lay the inspector out as sections under a rule ([19d0be3](https://github.com/moseph333/karaoke-studio/commit/19d0be3a0aef7d2d7149bb7279e87355a2760731))
* **mix:** set a level for each vocal part and each singer's lines ([b397086](https://github.com/moseph333/karaoke-studio/commit/b39708620967bcf6376d3249d6b719c59cde2d19))
* **processing:** show progress as one large numeral and say what the song is doing ([93419c6](https://github.com/moseph333/karaoke-studio/commit/93419c6d1e5e2c5964e2cf3ae2eb115752d4a70a))
* **pwa:** redraw the app icon, shortcut icons and offline page ([5d96993](https://github.com/moseph333/karaoke-studio/commit/5d969933ed8481788144bb787bab5a710f5fad68))
* **pwa:** show the new look in the link preview and the install screenshots ([61048d8](https://github.com/moseph333/karaoke-studio/commit/61048d86a5c8d51e59e9fa7381f5e18e7af6ae5b))
* **separation:** let the worker pick its two stems by tag ([3e560d7](https://github.com/moseph333/karaoke-studio/commit/3e560d7a449d0d7096e822dea47f3215f4332034))
* **stage:** remove the live preview badge from the stage ([bd634b6](https://github.com/moseph333/karaoke-studio/commit/bd634b60c1edabcff50e16993db5540bc16c7588))
* **stems:** split a song's vocals into lead and backing parts ([36a5de8](https://github.com/moseph333/karaoke-studio/commit/36a5de88d20244a4636889f200211399b80476b6))
* **stems:** split the lead into a male and a female voice ([2e05c29](https://github.com/moseph333/karaoke-studio/commit/2e05c2945f1f53026328650c4a99ff5a7deb6a9b))
* **stems:** split the vocals of a finished song as a background job ([aaded5d](https://github.com/moseph333/karaoke-studio/commit/aaded5d180859d990f5492ab3cd4e81a5b2fdd8b))
* **studio:** call the phone's third tab "Mix & Look" ([bbc1895](https://github.com/moseph333/karaoke-studio/commit/bbc189575b167c3f95c97372ed3209d21fbdb68e))
* **studio:** keep backing vocals or a duet partner in the mix ([294ffc7](https://github.com/moseph333/karaoke-studio/commit/294ffc78f9d6b72903e434eb77ae1fe0cbe99ce6))
* **studio:** keep the male or the female voice of a duet in the mix ([7d21241](https://github.com/moseph333/karaoke-studio/commit/7d21241d6c24687e0fcf0eae6d8cbd6a27c7a3ad))
* **studio:** set the song header in marquee capitals and rule off the inspector ([d0091a8](https://github.com/moseph333/karaoke-studio/commit/d0091a8171f007ce38dc6716a92c0ded6ec5f12d))
* **studio:** split lead and backing vocals from the audio mix panel ([de46376](https://github.com/moseph333/karaoke-studio/commit/de463762b492b278806123a7977847c2dc2f2e61))
* **theme:** marquee colours, square corners and no shadows ([8cbf824](https://github.com/moseph333/karaoke-studio/commit/8cbf8241cde199f4150b09717864c7a0cc76848e))
* **theme:** retire the app themes and style the app from the stylesheet alone ([58608b4](https://github.com/moseph333/karaoke-studio/commit/58608b4c53abe78ea20ba2c9ac8e3990ddf67aee))
* **timeline:** light the word being sung and take the boxes out of the timeline's dialogs ([d8802c0](https://github.com/moseph333/karaoke-studio/commit/d8802c04f3b91b007a2ae41a3278b83a869347e4))
* **timeline:** list lyric lines as numbered rows and light the one being sung ([a787493](https://github.com/moseph333/karaoke-studio/commit/a7874932a8185e0d53bff5d232a526f0d00998cd))
* **timeline:** show tap sync as a lit band and the word editor as words over their times ([1e690d3](https://github.com/moseph333/karaoke-studio/commit/1e690d3a82ac7ed2a07f63d6dbf456b12d2efd61))
* **transport:** show the time in marquee numerals beside a square play block ([dc0017d](https://github.com/moseph333/karaoke-studio/commit/dc0017d4e9a16092f31e754e68f76900d68e8826))
* **ui:** draw checkboxes as squares and outline every field in the text colour ([612857c](https://github.com/moseph333/karaoke-studio/commit/612857c921c74392350218ab5e61581e6a46b184))
* **ui:** drop gradients, glow, blur, tints and rounded shapes from every screen ([c8a9ed2](https://github.com/moseph333/karaoke-studio/commit/c8a9ed2ada79fdeee015fae65927adc1abf9e63b))
* **ui:** set small labels in sentence case and nothing under 13px ([16e8ea0](https://github.com/moseph333/karaoke-studio/commit/16e8ea04aa67a84e5aa35700bd2901487949794a))
* **ui:** solid primary buttons and flat badges, without gradient variants ([5116929](https://github.com/moseph333/karaoke-studio/commit/5116929a1abfd4a14ca3e0cb6cb24a2cae281743))

## [2.12.0](https://github.com/moseph333/karaoke-studio/compare/v2.11.0...v2.12.0) (2026-11-19)


### Features

* **intake:** find the songs in a whole-album link or upload ([a65c790](https://github.com/moseph333/karaoke-studio/commit/a65c790d3005219f590986c12d5bb08769bb1f34))
* **studio:** pick the songs to make from a whole album ([e17ae48](https://github.com/moseph333/karaoke-studio/commit/e17ae4812db0e00f75023dcbd3745585cc2d5c4d))


### Bug Fixes

* **lyrics:** keep another artist's like-named song from replacing the song's own lyrics ([19b7463](https://github.com/moseph333/karaoke-studio/commit/19b746315d1e156729f40f43671d3ec9458026d0))
* **sync:** start a song's first lines where they are sung, not on the intro's stage talk ([15f579f](https://github.com/moseph333/karaoke-studio/commit/15f579fcb11e6fb5b173ddcab0a5914cc8b4c42c))

## [2.11.0](https://github.com/moseph333/karaoke-studio/compare/v2.10.1...v2.11.0) (2026-11-19)


### Features

* **help:** say what to do when the search misses a song ([4e96308](https://github.com/moseph333/karaoke-studio/commit/4e963085a9c76cfb4d998d7ddcf1974670a143dc))
* **links:** make karaoke from a deezer song link ([e374aa6](https://github.com/moseph333/karaoke-studio/commit/e374aa6112aa9080f2cf7d1fd4e5398807f0c2f1))
* **search:** find songs by name in the music catalogs, typos and all ([3a3d47f](https://github.com/moseph333/karaoke-studio/commit/3a3d47f13ef733eb79d070945fca326b6643e0c3))
* **search:** list songs under the search box as you type ([65912e6](https://github.com/moseph333/karaoke-studio/commit/65912e69c976981bcd72c8497120b7ad1d6d298c))


### Bug Fixes

* **help:** cover refused live streams, over-long recordings and failed uploads in "Fix a problem" ([b6b7cd3](https://github.com/moseph333/karaoke-studio/commit/b6b7cd3d3ffe25e529ba3282db0feee725359450))
* **help:** list the search problem beside the other intake problem ([d98cb20](https://github.com/moseph333/karaoke-studio/commit/d98cb206d002192fef325dd1054c8420552ce98f))
* **intake:** fit the search box's placeholder and shorten the phone hint ([9c8a426](https://github.com/moseph333/karaoke-studio/commit/9c8a426a499571afd9f481934eb1c6b98650a85a))
* **search:** keep another version from being marked as the library's song ([6a85044](https://github.com/moseph333/karaoke-studio/commit/6a850443b3d1180e59aaa5eeca8b9c28d52db0af))

## [2.10.1](https://github.com/moseph333/karaoke-studio/compare/v2.10.0...v2.10.1) (2026-11-18)


### Bug Fixes

* **chords:** spell a transposed b chord with sharps in the studio too ([5c873db](https://github.com/moseph333/karaoke-studio/commit/5c873db9e79d5bc95e1218b7b334d8c3490d2916))
* **chords:** spell a transposed b chord with sharps when no key says otherwise ([bf1efe2](https://github.com/moseph333/karaoke-studio/commit/bf1efe22144398b5417a134761e2cf09445652af))
* **chords:** treat chords the server replaces as saved ([253eac5](https://github.com/moseph333/karaoke-studio/commit/253eac5eef505081d97c662931205257e81997c6))
* **cloud:** fall back to a local run on any error of the modal client ([94480e9](https://github.com/moseph333/karaoke-studio/commit/94480e9ff7ad5ab88694d33cb59710b772d7af4b))
* **cloud:** name the cloud gpu's own time limit when it stops a separation ([0a828b1](https://github.com/moseph333/karaoke-studio/commit/0a828b11edbb1e318b729345a94a786fd9ef55fa))
* **dialog:** keep a dialog open when a drag ends on the backdrop ([42f9bf3](https://github.com/moseph333/karaoke-studio/commit/42f9bf3e7a3980babb5dd022099e4026c5fee96f))
* **download:** never reuse a song whose download stopped part-way ([094f89a](https://github.com/moseph333/karaoke-studio/commit/094f89a43e49c4f71e16c29356599b7f277d75b9))
* **download:** refuse live streams and recordings longer than MAX_SONG_MINUTES ([2c83407](https://github.com/moseph333/karaoke-studio/commit/2c834073ebdedfe99a9058029fbd867e7f753a9a))
* **duet:** let range line numbers be typed without clamping each key ([475b107](https://github.com/moseph333/karaoke-studio/commit/475b107692e276ce854f500f93bb8d78c1501383))
* **errors:** explain a refused live stream or over-long recording ([e10796f](https://github.com/moseph333/karaoke-studio/commit/e10796faf30a01c035722eb85ff5a112be40fef1))
* **errors:** explain an ffmpeg timeout as unreadable audio ([1e9c2db](https://github.com/moseph333/karaoke-studio/commit/1e9c2dba741daf99f6d6eb1770269c0398b1689f))
* **errors:** give a failed upload advice that fits a file ([7dd16c9](https://github.com/moseph333/karaoke-studio/commit/7dd16c97edb79f35458b702b9aaeca98f343fd39))
* **export:** keep the youtube description within 5,000 characters and free of angle brackets ([9cd379c](https://github.com/moseph333/karaoke-studio/commit/9cd379cda8085781d484b1d1c295761b47d4eb0c))
* **export:** only call a description chaptered when it lists chapters ([aa8e1e2](https://github.com/moseph333/karaoke-studio/commit/aa8e1e212e34d86fd4f044a2640d27d7ad22f897))
* **guidance:** open timeline tools on the timeline tab and say why one is unavailable ([5623468](https://github.com/moseph333/karaoke-studio/commit/5623468784f1986948fed13b4a395b3b82e6c5db))
* **input:** leave enter to the input method while it composes text ([5708f19](https://github.com/moseph333/karaoke-studio/commit/5708f1927d11e24bd48399e0434a7edc5d208c32))
* **intake:** keep a restarted song from being marked cancelled by its old run ([77fef75](https://github.com/moseph333/karaoke-studio/commit/77fef750a1feb0115044308b825d191ecb68940f))
* **intake:** make the first mix's preview before taking the store lock ([38dd2ea](https://github.com/moseph333/karaoke-studio/commit/38dd2eab727d8d7d1a16c50c01c0680a7efe55dc))
* **intake:** start a failed song again under its own owner and quality ([0441a69](https://github.com/moseph333/karaoke-studio/commit/0441a691e9a2c0ad5917241734a9c2b9a65f1ac5))
* **intake:** start one pipeline when the same song is submitted twice at once ([74132ec](https://github.com/moseph333/karaoke-studio/commit/74132ec2f5df565f72112d61543e4ecd68a821ab))
* **library:** recover from a song link that cannot be opened ([4ad5488](https://github.com/moseph333/karaoke-studio/commit/4ad54883f82c0263783eb82de432a4ba831e6305))
* **lyrics:** check netease's fuller lyrics against the song's length ([3e12c8e](https://github.com/moseph333/karaoke-studio/commit/3e12c8ed502fccb7341eab36c98bff00cf592f39))
* **lyrics:** drop a translation dumped after a song with no closing timestamp ([2295a89](https://github.com/moseph333/karaoke-studio/commit/2295a89a5768bc8c2b8e761df533277d9118bffe))
* **lyrics:** keep "with" in a song title when looking up lyrics ([ac9a56d](https://github.com/moseph333/karaoke-studio/commit/ac9a56ddb5efc15ef2ae33905e3f290e3d49295d))
* **lyrics:** keep an ad-lib after a japanese line out of its romaji ([429eb7d](https://github.com/moseph333/karaoke-studio/commit/429eb7d27a72efdb698e43d56c873548bed5e52a))
* **lyrics:** keep an lrclib hit when a later lrclib request fails ([93276ab](https://github.com/moseph333/karaoke-studio/commit/93276abed21fb94e8c01a506829912d8a4188e43))
* **lyrics:** keep the right words when a note or marker is cut from a line ([482b362](https://github.com/moseph333/karaoke-studio/commit/482b362aacee0fb6412799f52d99ff6a05efa3ed))
* **lyrics:** prefer this version's plain lyrics over timing for another version ([28600b6](https://github.com/moseph333/karaoke-studio/commit/28600b635e2924eaf35f03f43919614494559333))
* **lyrics:** save lyrics on a song whose length is unknown ([2947ff4](https://github.com/moseph333/karaoke-studio/commit/2947ff4b9872ba0739bd200c8c1d43b8aad63858))
* **lyrics:** start the replace-lyrics search fresh each time it opens ([ea2bda6](https://github.com/moseph333/karaoke-studio/commit/ea2bda6eecc73d59a3452a70eabff4485e4fea5f))
* **lyrics:** stop the cleanup deleting sung words that look like notes ([2496f38](https://github.com/moseph333/karaoke-studio/commit/2496f389cc1207a12f43e60ed64fada1a4fff812))
* **menu:** keep a row's menu open while the page scrolls by itself ([38ac44b](https://github.com/moseph333/karaoke-studio/commit/38ac44b7c6789af04b350daa103484f3d1327751))
* **metadata:** keep typed track details while the library refreshes ([7ea6c3b](https://github.com/moseph333/karaoke-studio/commit/7ea6c3be37fb4176731e4e90f38e13c24ce8d547))
* **palette:** open a song as the server has it now ([6a24a52](https://github.com/moseph333/karaoke-studio/commit/6a24a5241dfd98a8b265dba904f422f49a1fa4f1))
* **pwa:** keep the service worker away from api and media pages ([b2a8999](https://github.com/moseph333/karaoke-studio/commit/b2a8999ab4bdf7cdca37d9b3b17111335841d409))
* **render:** export from a folder with an apostrophe in its name ([434657e](https://github.com/moseph333/karaoke-studio/commit/434657e0202bde56fe4bc4c1983529c672c3bb4a))
* **render:** give a long song's pitch-shifted export mix time to finish ([58cd85a](https://github.com/moseph333/karaoke-studio/commit/58cd85a9cb5654a1b68760e75b62759c9e8bc7f8))
* **render:** read ffmpeg's output leniently in a local render ([c6a2822](https://github.com/moseph333/karaoke-studio/commit/c6a2822dbd1b952d8028ef0cec91170d17f04505))
* **render:** render an export requested right after a cancel ([4995c10](https://github.com/moseph333/karaoke-studio/commit/4995c1079b427e9d4e783dd6196fec769488dd30))
* **search:** ignore clicks on search results while a song is starting ([f9ec678](https://github.com/moseph333/karaoke-studio/commit/f9ec678610b0e0a957e8a05b801674031583eb1e))
* **server:** answer cors preflights when a passphrase is set ([8436c42](https://github.com/moseph333/karaoke-studio/commit/8436c42e7d9b264b02b2627b5e117d3244c10e1e))
* **server:** read APP_VERSION from .env and ask git for the version once per process ([31776a2](https://github.com/moseph333/karaoke-studio/commit/31776a22457fb5289f66d6a35b1b60d1ce9575bf))
* **shortcuts:** go to line 1 on "next lyric line" during the intro ([7df672d](https://github.com/moseph333/karaoke-studio/commit/7df672d1d0074f17316911f805c170089b2c42b3))
* **shortcuts:** keep undo from reaching the studio behind an open dialog ([a650c4b](https://github.com/moseph333/karaoke-studio/commit/a650c4b47eb713c0659911cac72a2efbbf31dc39))
* **stage:** show the player's real volume in the fullscreen controls ([ce3f93a](https://github.com/moseph333/karaoke-studio/commit/ce3f93afa18aac51141c2150e4f482dd864865ae))
* **studio:** close a song's dialogs when the song is left ([c973c9d](https://github.com/moseph333/karaoke-studio/commit/c973c9dcf83c1cb545aa4b977e4008888828d062))
* **studio:** load help or the palette again after its code failed to load once ([cc884e5](https://github.com/moseph333/karaoke-studio/commit/cc884e53bf655d58e79bb29f23864c2df8cb16e0))
* **studio:** start each song with a fresh lyric editor ([7b4a4ae](https://github.com/moseph333/karaoke-studio/commit/7b4a4ae2015f4837ec481b9a45ddb9e5eff42937))
* **subtitles:** draw a backslash in a lyric once and never as a line break ([61ac761](https://github.com/moseph333/karaoke-studio/commit/61ac7616c3581bee571d54f4169f10a9057fcb23))
* **sync:** share a short burst of voice between its words by weight ([a647561](https://github.com/moseph333/karaoke-studio/commit/a647561dda2707008247e00ab275d1e212fd0f4b))
* **sync:** time a romanized line by its romaji when re-timing it or adding a repeat ([99d19ae](https://github.com/moseph333/karaoke-studio/commit/99d19aeed9734376eb11cb634a0c7b4def727890))
* **timeline:** hand the active word to the next line when it starts ([d0796f9](https://github.com/moseph333/karaoke-studio/commit/d0796f91ade880d4b649b848bca92fa7a155d69e))
* **timeline:** keep a server re-timing when edits are discarded or saved later ([886c329](https://github.com/moseph333/karaoke-studio/commit/886c329be9a0cfca01ec43841ca5a78fadba8dbe))
* **timeline:** keep the expanded line open through undo and redo ([862c2d0](https://github.com/moseph333/karaoke-studio/commit/862c2d0753f2e8ea1b5a20dabfcbb7ab69cc0d6f))
* **timeline:** let the last word of a line end later ([4f21870](https://github.com/moseph333/karaoke-studio/commit/4f218708237b9a86cd481cc27933f61022f88237))
* **update:** keep a commit that failed ci held back when a later check reads no result ([a072bee](https://github.com/moseph333/karaoke-studio/commit/a072beea98dfb7ae628508bce810895c413a8d3c))
* **update:** retry an update whose build or restart failed ([0655b82](https://github.com/moseph333/karaoke-studio/commit/0655b8294b848ceb3cfcb6432ccc245d8cc57023))
* **upload:** accept a custom backing track for ids that start with a dash or underscore ([aec080a](https://github.com/moseph333/karaoke-studio/commit/aec080ad94441552aa7567a5cce1e0c9165a1e7d))
* **upload:** let a removed audio file be picked again ([7967bdf](https://github.com/moseph333/karaoke-studio/commit/7967bdfc654a65114862e8b54492317a4628d7e8))
* **upload:** limit the length of an uploaded song's title, artist, creator and lyrics ([4f8f061](https://github.com/moseph333/karaoke-studio/commit/4f8f061c2af9ac3ae144f3151a3f7cbcb2ad26d3))
* **upload:** refuse oversized instrumentals and backgrounds before sending ([5f17a19](https://github.com/moseph333/karaoke-studio/commit/5f17a196706aeffc444ea326c3a99c427e626a14))
* **visualizer:** repaint the resting bars when a paused stage is resized ([3904c9e](https://github.com/moseph333/karaoke-studio/commit/3904c9eafe5a540d068e16e3c65cb99d2e7b464e))
* **vocal-range:** spell the recommended key as the chord sheet does ([8931421](https://github.com/moseph333/karaoke-studio/commit/89314214071582b4ef440a157867c376e3812b9a))
* **waveform:** stop the scrubber from sticking to the mouse ([c8f371e](https://github.com/moseph333/karaoke-studio/commit/c8f371ea729d27dfe9d318a482f97efce993156a))

## [2.10.0](https://github.com/moseph333/karaoke-studio/compare/v2.9.0...v2.10.0) (2026-11-17)


### Features

* **help:** explain a streaming song that was not found on youtube ([0cbf9ac](https://github.com/moseph333/karaoke-studio/commit/0cbf9ac710e91eae17eb4094efbcec799d1168c9))
* **help:** explain failed downloads from the new song sites ([07503c2](https://github.com/moseph333/karaoke-studio/commit/07503c2d1010b39906a5323db1d25f679c4fdddd))
* **intake:** download songs from soundcloud, bandcamp, vimeo and internet archive links ([1688a45](https://github.com/moseph333/karaoke-studio/commit/1688a45f1604d47555febb88b57a748cbb472007))
* **intake:** find spotify, apple music and tidal songs on youtube ([96a5e19](https://github.com/moseph333/karaoke-studio/commit/96a5e19ebce193eeb9151148131225889e19abca))
* **intake:** paste and share soundcloud, bandcamp, vimeo and internet archive links ([b2a97c1](https://github.com/moseph333/karaoke-studio/commit/b2a97c11e14efbc5fb15a7a1146d4c52740ad9a0))
* **intake:** take spotify, apple music and tidal links and show the youtube match ([39c3d6e](https://github.com/moseph333/karaoke-studio/commit/39c3d6e0576e564c25e4ce04d44746f7f887e01f))
* **pwa:** add new song, upload and continue shortcuts to the app icon ([a26f8f5](https://github.com/moseph333/karaoke-studio/commit/a26f8f5f9fe65de689a485735a4d31d1e1a1284e))
* **pwa:** match the bar under android's gesture pill to the app theme ([cd5076c](https://github.com/moseph333/karaoke-studio/commit/cd5076c60e81691770e1b0ab4cad5f07affb5c72))
* **transport:** keep the screen on while a song plays ([6de2d84](https://github.com/moseph333/karaoke-studio/commit/6de2d846358cdf49a654037560fc393e4fb1835c))


### Bug Fixes

* **errors:** show a validator's own message without the field name and prefix ([8b6d602](https://github.com/moseph333/karaoke-studio/commit/8b6d602ce43b04e503801a1cb36ae0266b3ba507))
* **pwa:** keep the page end, toasts and boot shell clear of see-through bars ([a1c3230](https://github.com/moseph333/karaoke-studio/commit/a1c3230f7eb37b41e537544e85af539aae31cabb))

## [2.9.0](https://github.com/moseph333/karaoke-studio/compare/v2.8.0...v2.9.0) (2026-11-17)


### Features

* **export:** say what an export starts and that it can be left running ([76c158e](https://github.com/moseph333/karaoke-studio/commit/76c158eb801784d70bf96e61fbc8add25b3b74bc))
* **export:** walk through the YouTube upload after a render ([3cbcff4](https://github.com/moseph333/karaoke-studio/commit/3cbcff46b455161d22cb2084809457fa9c52ef69))
* **help:** add a "Fix a problem" tab and a first-song guide to Help ([0d1eae5](https://github.com/moseph333/karaoke-studio/commit/0d1eae5afb824d108c0b2cf2b39f00e4edf3efbc))
* **help:** cover a failed render and the YouTube upload in "Fix a problem" ([811fa0f](https://github.com/moseph333/karaoke-studio/commit/811fa0f2db550d5def6df809b64943c134f4c97a))
* **intake:** explain a failed song in plain words and offer to try again ([1abda64](https://github.com/moseph333/karaoke-studio/commit/1abda64357456edb52899808ee79e9b83fc3d1f1))
* **intake:** say what to expect of a song before it is finished ([e5e390f](https://github.com/moseph333/karaoke-studio/commit/e5e390fb4128f496a9906669595e4862a4e3a3ce))
* **palette:** let other screens run a registered command by its id ([d83d245](https://github.com/moseph333/karaoke-studio/commit/d83d2459f0577d4869a7a0f07d81b389318f1f90))
* **studio:** add a song check-up that links each problem to its fix ([eb09312](https://github.com/moseph333/karaoke-studio/commit/eb093127e6e594dae0b1c843137a484f5d435ce6))
* **studio:** show first-time users a getting-started card instead of a toast ([6ec7fee](https://github.com/moseph333/karaoke-studio/commit/6ec7feee28c5e1e4712cc8b3c4197b42af7ba6a9))
* **timeline:** lead a song without lyrics to the lyric search ([cb51682](https://github.com/moseph333/karaoke-studio/commit/cb516827c42491d3e4456fbb046f68ca4c255285))

## [2.8.0](https://github.com/moseph333/karaoke-studio/compare/v2.7.0...v2.8.0) (2026-11-16)


### Features

* **editor:** split and merge lyric lines in the timeline ([5229809](https://github.com/moseph333/karaoke-studio/commit/52298097c16ee3db6385e7c690fa01679de8ac2a))
* **logging:** tag log lines and responses with a request id ([b08dbb7](https://github.com/moseph333/karaoke-studio/commit/b08dbb7db1c88e5ebf3d006581094773a6dcb549))
* **lyrics:** drop translation notes and repeat markers from fetched lyrics ([3dbfaa8](https://github.com/moseph333/karaoke-studio/commit/3dbfaa89e815ec5e39e8f564efb85f5fa78bafd0))
* **lyrics:** prefer clean lyric versions over all-caps or annotated ones ([aa73f1e](https://github.com/moseph333/karaoke-studio/commit/aa73f1e870680ee83da255628e1c48411e56c319))
* **lyrics:** rank the other-versions list and mark the version in use ([1317e51](https://github.com/moseph333/karaoke-studio/commit/1317e51d8b781eb9a695c3c25811828a47e5be26))
* **lyrics:** show the romaji under japanese lines and align with it ([5256e1e](https://github.com/moseph333/karaoke-studio/commit/5256e1e36acb655296f54a19e1520a30b6c2ef33))
* **lyrics:** split overlong lyric lines at natural breaks ([2753c78](https://github.com/moseph333/karaoke-studio/commit/2753c780d7f041e8970fdb8330694012c1c17530))
* **lyrics:** time japanese lyrics one character at a time ([3ed38d0](https://github.com/moseph333/karaoke-studio/commit/3ed38d00ba7f92bc5d83b5537e05adbfd87881d7))
* **lyrics:** turn all-caps lyrics into sentence case ([055d788](https://github.com/moseph333/karaoke-studio/commit/055d788a65ef5f19dea0718077286044aae0f9db))
* **lyrics:** use neteases fuller transcription when lrclib writes repeats once ([8d6bae9](https://github.com/moseph333/karaoke-studio/commit/8d6bae965aa13f6b0b1f7bdf2cd32ecf74abfaf6))
* **render:** show instrumental and outro cards during long gaps in exports ([b840435](https://github.com/moseph333/karaoke-studio/commit/b84043503e3e1158d0143c43bbb4784a8b4b3632))
* **security:** answer only the configured host names when allowed_hosts is set ([f303feb](https://github.com/moseph333/karaoke-studio/commit/f303feb82a8e98eecb25501bdb851818dac6492d))
* **stage:** show parenthesised ad-libs as backing vocals on stage and in exports ([395e318](https://github.com/moseph333/karaoke-studio/commit/395e31882feb268ff75836153ca300d67f1e025c))
* **sync:** fill uncovered vocals with repeats of short lines ([b4a2d66](https://github.com/moseph333/karaoke-studio/commit/b4a2d668bb39a046de975607f293566bc011b9f6))
* **sync:** report vocals that no lyric line covers ([4dee82d](https://github.com/moseph333/karaoke-studio/commit/4dee82d484b1ebc0c15e786ec00346db3e8b8dcd))
* **voices:** assign singer parts by voice after alignment ([f49765d](https://github.com/moseph333/karaoke-studio/commit/f49765d5fa653e872e1a92a358fcf86e2dc16a2a))
* **voices:** let each song name its singer parts ([f1f22f2](https://github.com/moseph333/karaoke-studio/commit/f1f22f267892f1e89aa39446e6fcb889d3f55696))


### Bug Fixes

* **api:** stop echoing exception text in failed requests ([2c38096](https://github.com/moseph333/karaoke-studio/commit/2c38096556b7be0f7a9e2c899c5c0cc678be4448))
* **auth:** cap the login limit's bookkeeping per client ip ([1d6b854](https://github.com/moseph333/karaoke-studio/commit/1d6b854a9e529d03a3d107cc7921d25a4bf14165))
* **auth:** count parallel wrong passphrases at login before checking the next ([56885b5](https://github.com/moseph333/karaoke-studio/commit/56885b538f7c187e7dceec77bd2216aba2c9bb68))
* **auth:** keep routes that only start like /api/auth behind the passphrase ([f66d264](https://github.com/moseph333/karaoke-studio/commit/f66d26481d4fdd8858892bca17acf5bda97a31d0))
* **auth:** log sign-ins, sign-outs and refused credentials ([556e729](https://github.com/moseph333/karaoke-studio/commit/556e729a1841cfddb600a117eb4097e06dc46b4b))
* **auth:** sign session tokens with a server secret as well as the passphrase ([0b5cf0f](https://github.com/moseph333/karaoke-studio/commit/0b5cf0f7485f49473e3221837616278e8f7c47e3))
* **cloud:** log the error a cloud gpu or cpu job raised ([02f79ee](https://github.com/moseph333/karaoke-studio/commit/02f79eeba7f16f0e3278f00e418bdde812511eb9))
* **cors:** ignore a wildcard in allowed origins ([3eb3d72](https://github.com/moseph333/karaoke-studio/commit/3eb3d7282c7d992edd27ad2a0767b0fc6e2d4679))
* **docs:** load the api reference viewer only if it matches its pinned hash ([46206a7](https://github.com/moseph333/karaoke-studio/commit/46206a7937ed4126e12e3f149c64f4c54f28ead7))
* **download:** read only the one video when refreshing a cached song ([8fc88a1](https://github.com/moseph333/karaoke-studio/commit/8fc88a1219dc4a95129f04044202825b9ae0a108))
* **download:** stop a cancelled download instead of retrying it with other clients ([5a6bfe8](https://github.com/moseph333/karaoke-studio/commit/5a6bfe821cec35842993078fe5b30865abdfb8b2))
* **intake:** change a song only while holding the store lock ([9262dc7](https://github.com/moseph333/karaoke-studio/commit/9262dc7d38ec864bbf955e78f6070bd753a3277a))
* **jobs:** ignore a cancel that arrives after the job has finished ([7b1c9fd](https://github.com/moseph333/karaoke-studio/commit/7b1c9fd1b006330fe7fb977e224c0e9234f7dbfe))
* **jobs:** keep server paths and pages of ffmpeg output out of stored errors ([eb16922](https://github.com/moseph333/karaoke-studio/commit/eb169224090d7280adac12dda561e8a18bc934d8))
* **jobs:** log when each background job starts, ends or fails ([a7a01f4](https://github.com/moseph333/karaoke-studio/commit/a7a01f48ab77e90ba117219069c1a32ea7edc668))
* **jobs:** release the cancel event of a job whose song was deleted before it ran ([9fa0af9](https://github.com/moseph333/karaoke-studio/commit/9fa0af9901e2a1d36d9c9569010d3de36393d68e))
* **logging:** keep text from requests from forging log lines ([ae2dd39](https://github.com/moseph333/karaoke-studio/commit/ae2dd39779072ba96d8e416d065d899eedefbdab))
* **logging:** log a cancelled intake or render as a cancel, not an error ([3712d70](https://github.com/moseph333/karaoke-studio/commit/3712d700a33b637baa246c4e6c090a18c2ec8fa9))
* **lyrics:** answer 507 when an in-request re-alignment cannot be saved ([c81569e](https://github.com/moseph333/karaoke-studio/commit/c81569e174f82ffeb9d7cd1c92b6f6bff3aee80a))
* **lyrics:** keep ranking lyric candidates as fast as before ([2f2682b](https://github.com/moseph333/karaoke-studio/commit/2f2682bed037d9c94e05dd1d336377e29ce91d02))
* **lyrics:** match lrclib versions whose names carry mix, feat or album prefixes ([fb67809](https://github.com/moseph333/karaoke-studio/commit/fb678096ee293999d9f7cb5ff27e315c7c762d23))
* **lyrics:** never split a long line inside parentheses ([423043f](https://github.com/moseph333/karaoke-studio/commit/423043ff887527c0c9962de97aa2a71cc067cbbc))
* **lyrics:** split fan-upload titles into artist and song when the uploader is not the artist ([79633c3](https://github.com/moseph333/karaoke-studio/commit/79633c372d7f9051c8c0a88bc666459c4b356ecc))
* **media:** warn when a song's length cannot be read and a guess is used ([0766c0f](https://github.com/moseph333/karaoke-studio/commit/0766c0f30a45b27cf29324e09f235f71187113ef))
* **projects:** log which song was deleted ([598fafd](https://github.com/moseph333/karaoke-studio/commit/598fafd8ff5e08bfa9cf989484ef6f2882754926))
* **render:** install japanese fonts in the cloud render image ([9d189c3](https://github.com/moseph333/karaoke-studio/commit/9d189c31b9b31594bcaad68e74e3c0039edb409f))
* **render:** keep a render's style settings from injecting into the subtitle file ([f24ace1](https://github.com/moseph333/karaoke-studio/commit/f24ace1ad67a6658e3cf76a6fd55d197e7cc9942))
* **render:** keep overlong lines on screen in exports ([7fcf095](https://github.com/moseph333/karaoke-studio/commit/7fcf0951586efcb40d822ebfaac90ec35fb0b196))
* **search:** only ever search youtube, never fetch a url from the query ([79f704b](https://github.com/moseph333/karaoke-studio/commit/79f704b9215c15e4ef294638b5aa0d0f5ae2072b))
* **security:** sandbox api and media responses and turn off unused browser features ([c937859](https://github.com/moseph333/karaoke-studio/commit/c937859ea167f61b59a7d84382e6deffe1a29eb6))
* **server:** answer unhandled errors with json and log them with the request ([574a186](https://github.com/moseph333/karaoke-studio/commit/574a186644c64520200ce2fea188fda914ddb0b5))
* **server:** refuse oversized request bodies before reading them ([98f77e7](https://github.com/moseph333/karaoke-studio/commit/98f77e7656fe5c4678cf29b12184168e9b3ebe02))
* **store:** keep tracebacks when projects.json cannot be read or written ([98de7b9](https://github.com/moseph333/karaoke-studio/commit/98de7b9232c3f7bcd3852b4b20730c134d8204c3))
* **studio:** back off status polling when the server keeps failing and pause it while signed out ([9bc1795](https://github.com/moseph333/karaoke-studio/commit/9bc17950ebf46dd6ea4f5898f39330ae2e1f4f4e))
* **studio:** close the help dialog or palette when its chunk fails instead of unmounting the studio ([4232f14](https://github.com/moseph333/karaoke-studio/commit/4232f14766154e4f8241045699f29646f92a98aa))
* **studio:** reload once when opening a song after a deploy removed the studio's chunk ([7e00175](https://github.com/moseph333/karaoke-studio/commit/7e00175a499d14d1f8cb479b07660668d99f30bb))
* **update:** log who forced an update and which versions it moves between ([fa94f29](https://github.com/moseph333/karaoke-studio/commit/fa94f29cee785833de3889cd67e7e51d64697b80))
* **update:** log why the git commands behind the update check fail ([029082c](https://github.com/moseph333/karaoke-studio/commit/029082caa3808aff81e18f0ced2a942b105b06b9))
* **update:** refuse cross-site update requests sent with a visitor's cookie ([786b9b5](https://github.com/moseph333/karaoke-studio/commit/786b9b53cb675bdcb7a43c53ced2790d9f8ba611))
* **upload:** give an upload's transcode time to finish and clean up after it fails ([d9b9d04](https://github.com/moseph333/karaoke-studio/commit/d9b9d0461242837996fcb5fdfcb70a0f9d75aee2))

## [2.7.0](https://github.com/moseph333/karaoke-studio/compare/v2.6.0...v2.7.0) (2026-11-15)


### Features

* **intake:** look lyrics up during separation and warm the cloud gpu early ([#33](https://github.com/moseph333/karaoke-studio/issues/33)) ([aaf3a03](https://github.com/moseph333/karaoke-studio/commit/aaf3a03a53a10af47cd6dc94cf3102f69caa7a61))
* **intake:** open the studio while vocal range and chords are still detected ([#35](https://github.com/moseph333/karaoke-studio/issues/35)) ([a6e3989](https://github.com/moseph333/karaoke-studio/commit/a6e3989d3b4b7db30b908b9df1a19388eb7791e4))

## [2.6.0](https://github.com/moseph333/karaoke-studio/compare/v2.5.0...v2.6.0) (2026-11-15)


### Features

* **home:** show a live lyric preview and load the first screen faster ([#30](https://github.com/moseph333/karaoke-studio/issues/30)) ([1e1a4ad](https://github.com/moseph333/karaoke-studio/commit/1e1a4ad3dd6028299cca139bbd2ad0119ce7ebb9))
* **sync:** save the neural listening pass and compute it on the cloud gpu ([#29](https://github.com/moseph333/karaoke-studio/issues/29)) ([8484ccf](https://github.com/moseph333/karaoke-studio/commit/8484ccf7918f73454402362c87d201315cb5bcb8))
* **update:** wait for ci before deploying and cut releases with release-please ([#31](https://github.com/moseph333/karaoke-studio/issues/31)) ([c033bc7](https://github.com/moseph333/karaoke-studio/commit/c033bc756c077a1f34ee4924b0e2a2919aee84d0))
