# CWA instance deployment

Keep a clean Git checkout separate from persistent data. On the current CWA
server, `/home/rodggrech/cwa-release` is the release checkout and its ignored
`data` symlink points at `/home/rodggrech/pagermon/data`. The previous dirty
checkout remains untouched as a fallback.

To deploy the latest `master` commit:

```sh
cd /home/rodggrech/cwa-release
bash scripts/deploy-cwa-instance.sh
```

The script refuses a dirty checkout or missing config, fast-forwards from
GitHub, records the previous Docker image, builds the new image and waits for
container health. If startup fails, it restores the previous image. It does not
change the data volume, but back it up separately before database migrations.

To restore the image recorded by the most recent deployment:

```sh
cd /home/rodggrech/cwa-release
bash scripts/rollback-cwa-instance.sh
```

Image rollback does not reverse database migrations. Review migration impact
before deploying a release that changes the schema.
