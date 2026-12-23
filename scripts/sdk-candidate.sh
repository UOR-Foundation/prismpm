#!/usr/bin/env bash
# Candidate transport tooling only. This never grants production acceptance.
set -euo pipefail
helper="$(dirname "$0")/sdk-candidate.mjs"

inspect_layout() {
  node "$helper" inspect "$@"
}

case "${1:-}" in
  install-cosign)
    directory=${2:?installation directory required}
    case "$(uname -m)" in
      x86_64) architecture=amd64; checksum=51c91de4d1a42872db0067b48518175e8cb08f6c1d53c21bdc8cb1c552f53afe ;;
      aarch64) architecture=arm64; checksum=c84ae4e7cf6e53144927a255cc74f160d737d916332d2e78eec681ec33b90977 ;;
      *) exit 2 ;;
    esac
    mkdir -p "$directory"
    curl --fail --location --silent --show-error \
      "https://github.com/sigstore/cosign/releases/download/v3.1.7/cosign-linux-${architecture}" \
      --output "$directory/cosign"
    printf '%s  %s\n' "$checksum" "$directory/cosign" | sha256sum --check --strict
    chmod 0755 "$directory/cosign"
    ;;
  install-oras)
    directory=${2:?installation directory required}
    case "$(uname -m)" in
      x86_64) architecture=amd64; checksum=a3f9600ede822fa0eacc1160cb27243c1253f62cf2ddada7bebe203c551e6bb6 ;;
      aarch64) architecture=arm64; checksum=26a0cc897d9237b828c997b767d096798cdb46184183e20765d623edaf3eba95 ;;
      *) exit 2 ;;
    esac
    mkdir -p "$directory"
    curl --fail --location --silent --show-error \
      "https://github.com/oras-project/oras/releases/download/v1.5.0/oras_1.5.0_linux_${architecture}.tar.gz" \
      --output "$directory/oras.tar.gz"
    printf '%s  %s\n' "$checksum" "$directory/oras.tar.gz" | sha256sum --check --strict
    tar -xzf "$directory/oras.tar.gz" -C "$directory" oras
    ;;
  inspect)
    test "$#" -eq 5
    inspect_layout "$2" "$3" "$4" "$5"
    ;;
  smoke)
    test "$#" -eq 5
    archive=$2; architecture=$3; revision=$4; evidence=$5
    inspect_layout "$archive" "$architecture" "$revision" "$evidence"
    digest=$(<"$evidence/digest.txt")
    source "$(dirname "$0")/sdk-owned-session.sh"
    scratch=$(mktemp -d)
    sdk_owned_begin
    cleanup() {
      local primary=$? failed=0
      trap - EXIT
      if ! sdk_owned_cleanup; then failed=1; fi
      if ! rm -r -- "$scratch"; then failed=1; fi
      if test "$primary" -ne 0; then exit "$primary"; fi
      exit "$failed"
    }
    trap cleanup EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    # OCI-only here: this test transports the exact OCI artifact, never Docker conversion.
    printf '%s\n' '{"distSpecVersion":"1.1.1","http":{"address":"0.0.0.0","port":5000},"log":{"level":"warn"},"storage":{"rootDirectory":"/tmp/zot"}}' > "$scratch/config.json"
    sdk_owned_volume registry-config
    volume=$SDK_SESSION_VOLUME
    sdk_owned_container registry \
      ghcr.io/project-zot/zot@sha256:cd2aea942f428630bcb4190542be6abd35e14177aab84fc7ccad0dca8ecb363d "$volume" \
      --publish 127.0.0.1::5000 \
      --read-only --tmpfs /tmp:rw,nosuid,nodev --volume "$volume:/config" \
      ghcr.io/project-zot/zot@sha256:cd2aea942f428630bcb4190542be6abd35e14177aab84fc7ccad0dca8ecb363d \
      serve /config/config.json
    registry=$SDK_SESSION_CONTAINER
    docker container cp "$scratch/config.json" "$registry:/config/config.json"
    docker container start "$registry" >/dev/null
    endpoint=$(docker container port "$registry" 5000/tcp | sed -n '1p')
    [[ $endpoint =~ ^127\.0\.0\.1:[0-9]+$ ]] || exit 2
    # Run on the native GitHub runner, not inside the tested image.
    ready=0
    for attempt in $(seq 1 20); do
      if curl --fail --silent --max-time 2 "http://$endpoint/v2/" >/dev/null; then ready=1; break; fi
      sleep 0.25
    done
    if test "$ready" -ne 1; then docker logs "$registry" >&2; exit 1; fi
    oras cp --from-oci-layout --to-plain-http "$archive@$digest" "$endpoint/sdk:candidate"
    test "$(oras resolve --plain-http "$endpoint/sdk:candidate")" = "$digest"
    image="$endpoint/sdk@$digest"
    docker pull --platform "linux/$architecture" "$image"
    sdk_count=0
    sdk() {
      local cid primary=0 retired=0
      sdk_count=$((sdk_count + 1))
      sdk_owned_container "smoke-$sdk_count" "$image" '' \
        --user 1000:1000 --network none --cap-drop ALL \
        --security-opt no-new-privileges "$image" "$@" || return "$?"
      cid=$SDK_SESSION_CONTAINER
      docker container start --attach "$cid" || primary=$?
      # Docker attach can return successfully even when the process failed.
      if test "$primary" -eq 0; then
        primary=$(sdk_owned_docker container inspect "$cid" --format '{{.State.ExitCode}}') || primary=$?
        [[ $primary =~ ^[0-9]+$ ]] || primary=1
      fi
      sdk_owned_retire_container "$cid" || retired=$?
      if test "$primary" -ne 0; then return "$primary"; fi
      return "$retired"
    }
    # Run in the owning shell, never a substitution that loses registered IDs.
    sdk id -u > "$scratch/uid"
    test "$(cat "$scratch/uid")" = 1000
    PRISMPM_TEST_SDK_IMAGE="$image" node --test "$(dirname "$helper")/sdk-runtime-exec.test.mjs"
    sdk prismpm --json completion bash > "$evidence/cli.json"
    sdk cat /opt/prismpm/share/inventory.json > "$evidence/inventory.json"
    sdk cat /opt/prismpm/share/standards.lock > "$evidence/standards.lock"
    sdk sh -ec '
      project=$(mktemp -d /tmp/prismpm-standards.XXXXXXXX)
      cp /opt/prismpm/share/standards.lock "$project/standards.lock"
      prismpm --json --project "$project" authority resolve --locked
    ' > "$evidence/authority-result.json"
    sdk sh -ec '
      cp -a /opt/prismpm/share/conformance-root/examples/Calculator /tmp/Calculator
      chmod -R u+w /tmp/Calculator
      prismpm --json --project /tmp/Calculator check
    ' > "$evidence/model-check.json"
    # Fail closed on a PATH tool inserted ahead of the SDK inventory. The error
    # result is joined to stdout inside the container: the host's stderr also
    # carries the owned-session retirement record, which is not evidence.
    if sdk sh -ec '
      mkdir /tmp/shadow
      cp /usr/bin/true /tmp/shadow/lean
      PATH="/tmp/shadow:$PATH" prismpm --json completion bash 2>&1
    ' > "$evidence/tamper.json"; then
      echo 'candidate accepted a shadowed SDK tool' >&2
      exit 1
    fi
    grep -Fq 'PP5401' "$evidence/tamper.json"
    node "$helper" record "$evidence" "$architecture" "$revision" "$digest"
    if test -n "${GITHUB_OUTPUT:-}"; then
      printf 'manifest-digest=%s\nimage-id=%s\n' "$digest" \
        "$(docker image inspect "$image" --format '{{.Id}}')" >> "$GITHUB_OUTPUT"
    fi
    ;;
  *) echo 'usage: sdk-candidate.sh install-oras|install-cosign DIR | inspect|smoke OCI_TAR ARCH SOURCE_SHA EVIDENCE_DIR' >&2; exit 2 ;;
esac
