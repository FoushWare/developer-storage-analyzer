import type { ScannerDefinition } from '@dsa/core';
import { besideMarker, probeLocations, userCache, type LocationSpec } from './helpers.ts';

const vm = (
  path: string,
  displayName: string,
  reason: string,
  regeneration: string,
): LocationSpec => ({
  path,
  displayName,
  risk: 'high',
  method: 'none',
  reason,
  regeneration,
  safetyNotes: [
    'Report-only: contains virtual machines, containers or volumes. Remove them with the tool itself.',
  ],
});

/** Terraform, Helm, Kubernetes, local VMs, Vagrant and Pulumi (#82). */
export const devopsScanner: ScannerDefinition = {
  id: 'devops',
  name: 'DevOps & VMs',
  category: 'devops',
  description:
    'Terraform/Terragrunt, Helm, minikube, Vagrant and Pulumi caches, plus the footprint of local container VMs (Podman, Colima, Lima) and desktop virtual machines.',
  platforms: ['darwin', 'linux'],
  detection:
    'Known locations in the home directory; project traversal for .terraform beside *.tf, .terragrunt-cache beside terragrunt.hcl and .vagrant beside Vagrantfile.',
  permissions: 'Read access to the home directory and scan roots. No commands are run.',
  riskPolicy:
    'Plugin and chart caches are low. Project .terraform, Vagrant boxes and Pulumi plugins are medium. VM disks, minikube machines, Podman storage and project .vagrant folders are report-only.',
  cleanupStrategy:
    'Move caches to Trash. VMs and container storage are never removed by this tool: use podman/colima/limactl/minikube/vagrant.',
  regeneration:
    'terraform init, helm repo update, minikube start, vagrant box add and pulumi plugin install download them again.',
  cancellation: 'Abort checked between locations and per directory.',
  errorHandling: 'Missing tools are skipped; permission errors become warnings.',
  async scan(ctx) {
    const darwin = ctx.platform.platform === 'darwin';
    return probeLocations(ctx, [
      {
        path: '.terraform.d/plugin-cache',
        displayName: 'Terraform plugin cache',
        risk: 'low',
        reason: 'Provider binaries shared between workspaces',
        regeneration: 'terraform init',
      },
      {
        path: userCache(ctx, 'helm'),
        displayName: 'Helm cache',
        risk: 'low',
        reason: 'Downloaded charts and repository indexes',
        regeneration: 'helm repo update',
      },
      {
        path: '.minikube/cache',
        displayName: 'minikube download cache',
        risk: 'low',
        reason: 'Downloaded ISOs, preloaded images and binaries',
        regeneration: 'Re-downloaded by minikube start',
      },
      vm(
        '.minikube/machines',
        'minikube machines',
        'minikube cluster VMs',
        'minikube start creates a new cluster',
      ),
      {
        path: '.vagrant.d/boxes',
        displayName: 'Vagrant boxes',
        risk: 'medium',
        reason: 'Downloaded base boxes',
        regeneration: 'vagrant box add (or the next vagrant up)',
        safetyNotes: ['Prefer `vagrant box prune`, which keeps boxes still in use'],
      },
      {
        path: '.pulumi/plugins',
        displayName: 'Pulumi plugins',
        risk: 'medium',
        reason: 'Downloaded Pulumi provider plugins',
        regeneration: 'pulumi plugin install',
      },
      {
        path: '.config/gcloud/logs',
        displayName: 'gcloud CLI logs',
        risk: 'low',
        reason: 'Google Cloud CLI command logs',
        regeneration: 'Not needed; new logs are written as you use gcloud',
      },
      darwin
        ? vm(
            '.local/share/containers/podman/machine',
            'Podman machines',
            'Podman machine VM disks (images, containers and volumes live inside)',
            'podman machine init',
          )
        : vm(
            '.local/share/containers/storage',
            'Podman storage',
            'Rootless Podman images, containers and volumes',
            'podman pull',
          ),
      vm(
        '.colima',
        'Colima VMs',
        'Colima VM disks (Docker/containerd data lives inside)',
        'colima start',
      ),
      vm('.lima', 'Lima VMs', 'Lima VM disks', 'limactl start'),
      vm('VirtualBox VMs', 'VirtualBox VMs', 'VirtualBox virtual machines', 'Not regenerable'),
      ...(darwin
        ? [
            vm(
              'Library/Containers/com.utmapp.UTM/Data/Documents',
              'UTM virtual machines',
              'UTM virtual machines',
              'Not regenerable',
            ),
            vm(
              'Parallels',
              'Parallels virtual machines',
              'Parallels Desktop virtual machines',
              'Not regenerable',
            ),
          ]
        : []),
    ]);
  },
  projectRules: [
    {
      names: ['.terraform'],
      technologies: ['terraform'],
      async match() {
        return {
          risk: 'medium',
          artifactKind: 'dependencies',
          reason: 'Terraform working directory (providers and modules)',
          evidence: ['.tf files beside .terraform/'],
          regeneration: 'terraform init',
          safetyNotes: [
            'State files stay in the project or the remote backend; run terraform init again before plan/apply',
          ],
        };
      },
    },
    besideMarker({
      names: ['.terragrunt-cache'],
      technologies: ['terraform'],
      marker: /^terragrunt\.hcl$/,
      markerLabel: 'terragrunt.hcl',
      label: 'Terragrunt cache',
      artifactKind: 'cache',
      regeneration: 'Recreated by the next terragrunt run',
    }),
    {
      names: ['.vagrant'],
      technologies: ['vagrant'],
      async match() {
        return {
          risk: 'high',
          method: 'none',
          reason: 'Vagrant machine state for this project',
          evidence: ['Vagrantfile beside .vagrant/'],
          regeneration: 'Use vagrant destroy to remove the machine',
          safetyNotes: ['Report-only: deleting it orphans the running VM'],
        };
      },
    },
  ],
};
