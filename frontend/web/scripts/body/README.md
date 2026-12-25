# Where `public/body.bin` comes from

The 3D body is made from MakeHuman's base mesh and shape files, which MakeHuman releases under CC0 1.0 (free for any use,
no credit needed). `bake.py` blends the shapes, smooths the figure, adds plain clothes and hair, shades it and writes
`body.bin` (252 KB). It is a drawing aid, not an anatomical or medical model.

The inputs are not kept in this repository. To bake again, put these files from the MakeHuman community repository beside
the scripts: `base.obj`, `caucasian-female-young.target`, `african-female-young.target`, `asian-female-young.target`,
`universal-female-young-averagemuscle-averageweight.target` and `stomach-pregnant-incr.target`. Then run
`python3 bake.py` (needs numpy and scipy) then `python3 soften.py body.bin ../../public/body.bin`.
