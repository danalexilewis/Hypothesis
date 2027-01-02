import { packager } from '@electron/packager'

const [dir, out, electronZipDir, electronVersion, platform, arch] = process.argv.slice(2)
await packager({
  dir, out, electronZipDir, electronVersion, platform, arch, tmpdir: false,
  name: 'Hypothesis',
  protocols: [{ name: 'Hypothesis article', schemes: ['hypothesis'] }],
  appBundleId: 'org.hypothesis.library',
  asar: true,
  prune: false,
  overwrite: true,
})
