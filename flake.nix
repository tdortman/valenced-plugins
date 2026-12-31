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
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.mkShell {
            packages = with pkgs; [
              android-tools
              biome
              bun
              jdk25
              jq
              nodejs
              shellcheck
              treefmtFor.${system}.config.build.wrapper
            ];

            env = {
              BUN = nixpkgs.lib.getExe pkgs.bun;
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
