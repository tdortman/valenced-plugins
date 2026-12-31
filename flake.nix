{
  description = "External Valenced plugins";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      treefmt-nix,
    }:
    let
      forAllSystems = nixpkgs.lib.genAttrs [
        "x86_64-linux"
        "aarch64-linux"
      ];

      treefmtFor = forAllSystems (
        system:
        treefmt-nix.lib.evalModule nixpkgs.legacyPackages.${system} {
          projectRootFile = "flake.nix";
          programs = {
            biome = {
              enable = true;
              settings = removeAttrs (builtins.fromJSON (builtins.readFile ./biome.json)) [
                "$schema"
                "vcs"
              ];
            };
            google-java-format = {
              enable = true;
              aospStyle = true;
            };
            ktlint.enable = true;
            nixfmt.enable = true;
            shellcheck = {
              enable = true;
              external-sources = true;
            };
            shfmt.enable = true;
            yamlfmt.enable = true;
          };
        }
      );
    in
    {
      devShells = forAllSystems (
        system:
        let
          pkgs = import nixpkgs {
            inherit system;
            config = {
              allowUnfree = true;
              android_sdk.accept_license = true;
            };
          };
          androidSdk =
            (pkgs.androidenv.composeAndroidPackages {
              # Keep 36.0.0 for AGP 9.1.1's default buildToolsVersion (read-only SDK); dexJar picks 37.0.0's d8.
              buildToolsVersions = [
                "36.0.0"
                "37.0.0"
              ];
              includeEmulator = false;
              includeNDK = false;
              includeSystemImages = false;
              platformVersions = [ "36" ];
            }).androidsdk;
          androidSdkRoot = "${androidSdk}/libexec/android-sdk";
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              android-tools
              androidSdk
              biome
              bun
              jdk25
              jq
              nodejs
              shellcheck
              treefmtFor.${system}.config.build.wrapper
            ];

            env = {
              ANDROID_HOME = androidSdkRoot;
              ANDROID_SDK_ROOT = androidSdkRoot;
              BUN = nixpkgs.lib.getExe pkgs.bun;
              GRADLE_OPTS = "-Dorg.gradle.project.android.aapt2FromMavenOverride=${androidSdkRoot}/build-tools/37.0.0/aapt2";
              JAVA_HOME = pkgs.jdk25.home;
            };
          };
        }
      );

      formatter = forAllSystems (system: treefmtFor.${system}.config.build.wrapper);

      checks = forAllSystems (system: {
        formatting = treefmtFor.${system}.config.build.check self;
      });
    };
}
